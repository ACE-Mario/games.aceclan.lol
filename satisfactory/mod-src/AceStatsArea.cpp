// ACE Stats 1.5: take down a build by drawing a box on map.aceclan.lol/admin.
//
// Routes (all need the admin key in X-Ace-Key, like every /api/admin route):
//   POST /api/admin/area/preview {x1, y1, x2, y2, zMin?, zMax?, edges?, skip?}
//        -> what WOULD go: {ok, total, types:[{key, name, kind, count}], cannot:[{name, count}], refund:[{name, amount}],
//           points:[[x, y, typeIndex], ...], pointsCut, players:[names standing in the box], area:{...}}
//   POST /api/admin/area/delete  {same box + skip, refundTo: "<player>" | "area" | "none", expect: <total from the preview>}
//        -> makes a safety save BeforeAreaDelete_<date> FIRST, then dismantles everything in the box and gives back
//           the build cost plus whatever was inside (inventory, else crates). {ok, removed, save, refund, toInventory,
//           toCrates, crates}. Refused if the box no longer holds `expect` buildings (someone built or took something
//           since the preview), so you always delete what you looked at.
//   GET  /api/admin/area/history -> {ok, list:[{at, save, removed, refundTo, area, undone}]} (newest first)
//   POST /api/admin/area/undo    {save} -> loads that safety save (one from the history list only), after first
//           saving the world as it is now (BeforeUndo_<date>), so the undo can be undone too. Rolls back EVERYTHING
//           since that save, not just the delete, and everyone online gets put back to where they were then.
//
// Box: game units (cm), the same X/Y the live map uses. zMin/zMax (cm) are optional: leave them out for the whole
// height, or set them to take only one floor of a stacked build. edges (default true): belts, pipes, rails, hypertubes
// and power lines that only CROSS the edge of the box go too, so nothing is left dangling.
// skip: class paths (types[].key from the preview) to leave standing, e.g. keep the foundations.
//
// "Inside" means: the building's middle is in the box. Belts/pipes/rails/hypertubes: any point along them (with edges)
// or their middle (without). Power lines: either end (with edges) or both ends (without). A power pole's or machine's
// own wires always go with it (the game's "child dismantle" list), the same as dismantling it by hand.
//
// Like the rest of the admin code, the web thread never touches game objects: all the looking and deleting runs on
// the game thread through AceAdmin::OnGameThread, and the web thread only waits for the answer.
#include "AceStatsWeb.h"
#include "AceStatsController.h"
#include "AceStatsModule.h"
#include "AceStatsFind.h"

#include "Async/Async.h"
#include "Containers/Ticker.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/ScopeExit.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "UObject/UObjectIterator.h"
#include "Components/SplineComponent.h"
#include "GameFramework/GameStateBase.h"
#include "GameFramework/PlayerState.h"

#include "Buildables/FGBuildable.h"
#include "Buildables/FGBuildableFactory.h"
#include "Buildables/FGBuildableWire.h"
#include "Buildables/FGBuildablePowerPole.h"
#include "FGLightweightBuildableSubsystem.h"
#include "FGCharacterPlayer.h"
#include "FGCrate.h"
#include "FGDismantleInterface.h"
#include "FGInventoryComponent.h"
#include "FGItemPickup_Spawnable.h"
#include "FGSaveSession.h"
#include "Resources/FGItemDescriptor.h"
#include "Controller/FGServerSaveGameController.h"
#include <atomic>

// Helpers that already live in AceStatsAdmin.cpp (namespace AceAdmin, not static), declared here so this file can use
// them without touching that one. Same signatures as there.
namespace AceAdmin
{
	bool Authorise(const FAceHttpRequest& R, FAceHttpResponse& Response);
	FString AdminJson(const TSharedRef<FJsonObject>& Json);
	bool OnGameThread(TFunction<FString(UAceStatsController&)> Work, FString& OutJson);
	TSharedPtr<FJsonObject> ParseBody(const FAceHttpRequest& R);
	FString ClientOf(const FAceHttpRequest& R);
	AFGCharacterPlayer* FindCharacter(UAceStatsController& C, const FString& Player, FString& OutName);
}

namespace AceArea
{
	using namespace AceAdmin;

	constexpr int32 MaxTargets = 20000;   // one delete takes at most this many buildings (a whole mega-base is more)
	constexpr int32 MaxPoints = 6000;     // dots sent back for the preview map
	constexpr float SampleStepCm = 400.f; // how often along a belt/pipe/rail we check "is this bit in the box"

	/** The box drawn on the map, in game cm. */
	struct FArea
	{
		double X1 = 0, Y1 = 0, X2 = 0, Y2 = 0;   // sorted so X1 <= X2, Y1 <= Y2
		bool bHasZ = false;
		double ZMin = -1e9, ZMax = 1e9;
		bool bEdges = true;

		bool InXY(const FVector& P) const { return P.X >= X1 && P.X <= X2 && P.Y >= Y1 && P.Y <= Y2; }
		bool In(const FVector& P) const { return InXY(P) && (!bHasZ || (P.Z >= ZMin && P.Z <= ZMax)); }
	};

	/** One thing that will be removed: a real actor, or a lightweight (foundation, wall, beam...) by class + index. */
	struct FTarget
	{
		TWeakObjectPtr<AFGBuildable> Actor;
		TSubclassOf<AFGBuildable> LightClass;
		int32 LightIndex = INDEX_NONE;
		UClass* Class = nullptr;
		FVector Loc = FVector::ZeroVector;
	};

	/** What the box holds. */
	struct FFound
	{
		TArray<FTarget> Targets;
		TMap<UClass*, int32> Cannot;   // buildings the game says can't be dismantled (e.g. the Space Elevator)
		bool bCut = false;             // more than MaxTargets
	};

	/** The kind a type is filed under on the page (just for grouping the list). */
	const TCHAR* KindOf(const UClass* Cls, bool bLight)
	{
		if (bLight) return TEXT("structure");
		const FString N = Cls ? Cls->GetName() : FString();
		if (Cls && Cls->IsChildOf(AFGBuildableWire::StaticClass())) return TEXT("power");
		if (Cls && Cls->IsChildOf(AFGBuildablePowerPole::StaticClass())) return TEXT("power");
		if (N.Contains(TEXT("Conveyor")) || N.Contains(TEXT("Pipe")) || N.Contains(TEXT("Railroad")) || N.Contains(TEXT("Train"))
			|| N.Contains(TEXT("Hyper")) || N.Contains(TEXT("Splitter")) || N.Contains(TEXT("Merger"))) return TEXT("logistics");
		if (Cls && Cls->IsChildOf(AFGBuildableFactory::StaticClass())) return TEXT("machine");
		return TEXT("structure");
	}

	/** The name players know ("Foundation 8m x 4m"), from the class default object; falls back to a tidied class name. */
	FString NameOf(UClass* Cls)
	{
		const AFGBuildable* Cdo = Cls ? Cast<AFGBuildable>(Cls->GetDefaultObject()) : nullptr;
		const FString Name = Cdo ? Cdo->mDisplayName.ToString() : FString();
		if (!Name.IsEmpty()) return Name;
		FString Raw = Cls ? Cls->GetName() : TEXT("Unknown");
		Raw.RemoveFromStart(TEXT("Build_"));
		Raw.RemoveFromEnd(TEXT("_C"));
		return Raw.Replace(TEXT("_"), TEXT(" "));
	}

	/** Is this actor buildable in the box? (See the rules at the top of the file.) */
	bool ActorInside(const AFGBuildable* B, const FArea& A, FVector& OutLoc)
	{
		OutLoc = B->GetActorLocation();
		// Power lines: by their two ends.
		if (const AFGBuildableWire* Wire = Cast<AFGBuildableWire>(B))
		{
			const FVector E0 = Wire->GetConnectionLocation(0), E1 = Wire->GetConnectionLocation(1);
			OutLoc = (E0 + E1) * 0.5f;
			return A.bEdges ? (A.In(E0) || A.In(E1)) : (A.In(E0) && A.In(E1));
		}
		// Belts, pipes, rails, hypertubes, lifts with a spline: walk along it.
		if (const USplineComponent* Spline = B->FindComponentByClass<USplineComponent>())
		{
			const float Len = Spline->GetSplineLength();
			if (Len > 1.f)
			{
				OutLoc = Spline->GetLocationAtDistanceAlongSpline(Len * 0.5f, ESplineCoordinateSpace::World);
				if (!A.bEdges) return A.In(OutLoc);
				const int32 Steps = FMath::Clamp(FMath::CeilToInt(Len / SampleStepCm), 1, 256);
				for (int32 i = 0; i <= Steps; ++i)
				{
					if (A.In(Spline->GetLocationAtDistanceAlongSpline(Len * i / Steps, ESplineCoordinateSpace::World))) return true;
				}
				return false;
			}
		}
		return A.In(OutLoc);
	}

	/** Finds everything in the box (game thread). Skip = class paths to leave alone. */
	void Find(UWorld* W, const FArea& A, const TSet<FString>& Skip, FFound& Out)
	{
		TSet<AFGBuildable*> Picked;   // actors already in Out.Targets (children can be reached twice)

		auto AddActor = [&](AFGBuildable* B, const FVector& Loc)
		{
			if (!B || Picked.Contains(B)) return;
			if (Out.Targets.Num() >= MaxTargets) { Out.bCut = true; return; }
			if (!IFGDismantleInterface::Execute_CanDismantle(B)) { Out.Cannot.FindOrAdd(B->GetClass())++; return; }
			Picked.Add(B);
			FTarget T;
			T.Actor = B;
			T.Class = B->GetClass();
			T.Loc = Loc;
			Out.Targets.Add(T);
		};

		// ---- real actors: machines, belts, pipes, poles, wires, rails, storage...
		TArray<AFGBuildable*> All;
		AceStatsFind<AFGBuildable>(W, All);
		TArray<AFGBuildable*> Inside;
		for (AFGBuildable* B : All)
		{
			if (!IsValid(B) || B->IsPendingKillPending() || B->GetIsDismantled()) continue;
			if (Skip.Contains(B->GetClass()->GetPathName())) continue;
			FVector Loc;
			if (!ActorInside(B, A, Loc)) continue;
			Inside.Add(B);
			AddActor(B, Loc);
		}
		// What the game would take down with them (a pole's or machine's wires, a station's bits), as if dismantled by hand.
		for (AFGBuildable* B : Inside)
		{
			TArray<AActor*> Children;
			IFGDismantleInterface::Execute_GetChildDismantleActors(B, Children);
			for (AActor* Child : Children)
			{
				AFGBuildable* CB = Cast<AFGBuildable>(Child);
				if (IsValid(CB) && !Skip.Contains(CB->GetClass()->GetPathName())) AddActor(CB, CB->GetActorLocation());
			}
		}

		// ---- lightweights: foundations, walls, ramps, beams, pillars... (not actors, so held by class + index)
		if (const AFGLightweightBuildableSubsystem* Light = AFGLightweightBuildableSubsystem::Get(W))
		{
			for (const auto& Pair : Light->GetAllLightweightBuildableInstances())
			{
				UClass* Cls = Pair.Key.Get();
				if (!Cls || Skip.Contains(Cls->GetPathName())) continue;
				for (int32 i = 0; i < Pair.Value.Num(); ++i)
				{
					const FRuntimeBuildableInstanceData& D = Pair.Value[i];
					if (!D.IsValidOnLoad()) continue;   // an empty slot (already removed)
					const FVector Loc = D.Transform.GetLocation();
					if (!A.In(Loc)) continue;
					if (Out.Targets.Num() >= MaxTargets) { Out.bCut = true; break; }
					FTarget T;
					T.LightClass = Cls;
					T.LightIndex = i;
					T.Class = Cls;
					T.Loc = Loc;
					Out.Targets.Add(T);
				}
			}
		}
	}

	/** What taking down everything in Found gives back: build cost + whatever was inside (machine/storage inventories). */
	void Refund(UWorld* W, const FFound& Found, TMap<UClass*, int32>& OutItems)
	{
		const AFGLightweightBuildableSubsystem* Light = AFGLightweightBuildableSubsystem::Get(W);
		for (const FTarget& T : Found.Targets)
		{
			TArray<FInventoryStack> Stacks;
			if (AFGBuildable* B = T.Actor.Get())
			{
				// The game's own dismantle refund: cost back and the contents, the same as the build gun gives.
				IFGDismantleInterface::Execute_GetDismantleRefund(B, Stacks, false);
			}
			else if (T.LightClass && Light)
			{
				const auto* Arr = Light->GetAllLightweightBuildableInstances().Find(T.LightClass);
				const AFGBuildable* Cdo = Cast<AFGBuildable>(T.LightClass->GetDefaultObject());
				if (Arr && Cdo && Arr->IsValidIndex(T.LightIndex))
				{
					const FRuntimeBuildableInstanceData& D = (*Arr)[T.LightIndex];
					Cdo->GetLightweightBuildableDismantleRefundReturns(W, D.BuiltWithRecipe, D.TypeSpecificData, Stacks);
				}
			}
			for (const FInventoryStack& S : Stacks)
			{
				UClass* Item = S.Item.GetItemClass();
				if (Item && S.NumItems > 0) OutItems.FindOrAdd(Item) += S.NumItems;
			}
		}
	}

	TArray<TSharedPtr<FJsonValue>> ItemList(const TMap<UClass*, int32>& Items)
	{
		TArray<TPair<FString, int32>> Rows;
		for (const TPair<UClass*, int32>& P : Items)
		{
			Rows.Emplace(UFGItemDescriptor::GetItemName(TSubclassOf<UFGItemDescriptor>(P.Key)).ToString(), P.Value);
		}
		Rows.Sort([](const TPair<FString, int32>& L, const TPair<FString, int32>& R) { return L.Value > R.Value; });   // most first
		TArray<TSharedPtr<FJsonValue>> List;
		for (const TPair<FString, int32>& Row : Rows)
		{
			TSharedRef<FJsonObject> O = MakeShared<FJsonObject>();
			O->SetStringField(TEXT("name"), Row.Key);
			O->SetNumberField(TEXT("amount"), Row.Value);
			List.Add(MakeShared<FJsonValueObject>(O));
		}
		return List;
	}

	TSharedRef<FJsonObject> AreaJson(const FArea& A)
	{
		TSharedRef<FJsonObject> O = MakeShared<FJsonObject>();
		O->SetNumberField(TEXT("x1"), FMath::RoundToDouble(A.X1));
		O->SetNumberField(TEXT("y1"), FMath::RoundToDouble(A.Y1));
		O->SetNumberField(TEXT("x2"), FMath::RoundToDouble(A.X2));
		O->SetNumberField(TEXT("y2"), FMath::RoundToDouble(A.Y2));
		if (A.bHasZ) { O->SetNumberField(TEXT("zMin"), A.ZMin); O->SetNumberField(TEXT("zMax"), A.ZMax); }
		O->SetBoolField(TEXT("edges"), A.bEdges);
		return O;
	}

	/** Names of online players whose body is in the box (they'll drop when the floor goes). */
	TArray<TSharedPtr<FJsonValue>> PlayersInside(UWorld* W, const FArea& A)
	{
		TArray<TSharedPtr<FJsonValue>> List;
		AGameStateBase* GS = W ? W->GetGameState() : nullptr;
		if (!GS) return List;
		for (const APlayerState* PS : GS->PlayerArray)
		{
			const APawn* Pawn = PS ? PS->GetPawn() : nullptr;
			if (Pawn && A.InXY(Pawn->GetActorLocation())) List.Add(MakeShared<FJsonValueString>(PS->GetPlayerName()));
		}
		return List;
	}

	/** The preview answer (game thread). */
	FString PreviewJson(UWorld* W, const FArea& A, const TSet<FString>& Skip)
	{
		FFound F;
		Find(W, A, Skip, F);
		TMap<UClass*, int32> Items;
		Refund(W, F, Items);

		// Count per type; each type gets an index the points refer to.
		TMap<UClass*, int32> TypeIndex;
		TArray<UClass*> Types;
		TArray<int32> Counts;
		for (const FTarget& T : F.Targets)
		{
			int32* Idx = TypeIndex.Find(T.Class);
			if (!Idx) { Idx = &TypeIndex.Add(T.Class, Types.Num()); Types.Add(T.Class); Counts.Add(0); }
			Counts[*Idx]++;
		}
		TArray<TSharedPtr<FJsonValue>> TypeList;
		for (int32 i = 0; i < Types.Num(); ++i)
		{
			TSharedRef<FJsonObject> O = MakeShared<FJsonObject>();
			O->SetStringField(TEXT("key"), Types[i]->GetPathName());
			O->SetStringField(TEXT("name"), NameOf(Types[i]));
			const bool bLight = Types[i]->GetDefaultObject() && !F.Targets.ContainsByPredicate([&](const FTarget& T) { return T.Class == Types[i] && T.Actor.IsValid(); });
			O->SetStringField(TEXT("kind"), KindOf(Types[i], bLight));
			O->SetNumberField(TEXT("count"), Counts[i]);
			TypeList.Add(MakeShared<FJsonValueObject>(O));
		}
		// Dots for the map: [x, y, type index], evenly thinned if there are lots.
		TArray<TSharedPtr<FJsonValue>> Points;
		const int32 Every = FMath::Max(1, FMath::DivideAndRoundUp(F.Targets.Num(), MaxPoints));
		for (int32 i = 0; i < F.Targets.Num(); i += Every)
		{
			const FTarget& T = F.Targets[i];
			TArray<TSharedPtr<FJsonValue>> P;
			P.Add(MakeShared<FJsonValueNumber>(FMath::RoundToInt(T.Loc.X)));
			P.Add(MakeShared<FJsonValueNumber>(FMath::RoundToInt(T.Loc.Y)));
			P.Add(MakeShared<FJsonValueNumber>(TypeIndex[T.Class]));
			Points.Add(MakeShared<FJsonValueArray>(P));
		}
		TArray<TSharedPtr<FJsonValue>> Cannot;
		for (const TPair<UClass*, int32>& P : F.Cannot)
		{
			TSharedRef<FJsonObject> O = MakeShared<FJsonObject>();
			O->SetStringField(TEXT("name"), NameOf(P.Key));
			O->SetNumberField(TEXT("count"), P.Value);
			Cannot.Add(MakeShared<FJsonValueObject>(O));
		}

		TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
		Root->SetBoolField(TEXT("ok"), true);
		Root->SetObjectField(TEXT("area"), AreaJson(A));
		Root->SetNumberField(TEXT("total"), F.Targets.Num());
		Root->SetBoolField(TEXT("cut"), F.bCut);
		Root->SetNumberField(TEXT("max"), MaxTargets);
		Root->SetArrayField(TEXT("types"), TypeList);
		Root->SetArrayField(TEXT("cannot"), Cannot);
		Root->SetArrayField(TEXT("refund"), ItemList(Items));
		Root->SetArrayField(TEXT("points"), Points);
		Root->SetBoolField(TEXT("pointsCut"), Every > 1);
		Root->SetArrayField(TEXT("players"), PlayersInside(W, A));
		return AdminJson(Root);
	}

	/** Gives the refund to a player (inventory first, the rest in crates round them) or drops it in crates at Where. */
	void Deliver(UWorld* W, AFGCharacterPlayer* Ch, const FVector& Where, const TMap<UClass*, int32>& Items,
		int32& OutToInventory, int32& OutToCrates, int32& OutCrates)
	{
		TArray<FInventoryStack> Rest;
		UFGInventoryComponent* Inv = Ch ? Ch->GetInventory() : nullptr;
		for (const TPair<UClass*, int32>& P : Items)
		{
			TSubclassOf<UFGItemDescriptor> Item = P.Key;
			int32 Left = P.Value;
			if (Inv)
			{
				const int32 Added = Inv->AddStack(FInventoryStack(Left, Item), true);
				OutToInventory += Added;
				Left -= Added;
			}
			OutToCrates += Left;
			const int32 StackSize = FMath::Max(1, UFGItemDescriptor::GetStackSize(Item));
			for (int32 N = Left; N > 0; N -= StackSize) Rest.Emplace(FMath::Min(N, StackSize), Item);
		}
		// Up to 30 stacks a crate; several crates go in a ring 3 m out, so they don't sit inside each other.
		constexpr int32 PerCrate = 30;
		const int32 NumCrates = (Rest.Num() + PerCrate - 1) / PerCrate;
		TArray<AActor*> Ignore;
		if (Ch) Ignore.Add(Ch);
		const FVector Centre = Ch ? Ch->GetActorLocation() : Where;
		for (int32 c = 0; c < NumCrates; ++c)
		{
			TArray<FInventoryStack> Chunk(Rest.GetData() + c * PerCrate, FMath::Min(PerCrate, Rest.Num() - c * PerCrate));
			FVector Pos = Centre;
			if (NumCrates > 1)
			{
				const float Angle = 2.f * PI * c / NumCrates;
				Pos += FVector(FMath::Cos(Angle), FMath::Sin(Angle), 0.f) * 300.f;
			}
			AFGCrate* Crate = nullptr;
			AFGItemPickup_Spawnable::SpawnInventoryCrate(W, Chunk, Pos, Ignore, Crate);
			if (Crate) ++OutCrates;
		}
	}

	/** Takes everything in the box down (game thread). Returns the JSON answer. */
	FString DeleteJson(UAceStatsController& C, const FArea& A, const TSet<FString>& Skip, const FString& RefundTo, int32 Expect,
		const FString& SaveName, int32& OutRemoved)
	{
		UWorld* W = C.World.Get();
		TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
		auto Fail = [&](const FString& Error) { Root->SetBoolField(TEXT("ok"), false); Root->SetStringField(TEXT("error"), Error); return AdminJson(Root); };
		if (!W) return Fail(TEXT("The world isn't loaded"));

		// Who gets the refund: a named online player, crates where the build was ("area"), or nobody ("none").
		AFGCharacterPlayer* Ch = nullptr;
		if (RefundTo != TEXT("area") && RefundTo != TEXT("none"))
		{
			FString Name;
			Ch = FindCharacter(C, RefundTo, Name);
			if (!Ch) return Fail(FString::Printf(TEXT("%s isn't online on foot to take the refund; pick someone else or crates in the area"), *RefundTo));
		}

		FFound F;
		Find(W, A, Skip, F);
		if (F.Targets.Num() != Expect)
		{
			return Fail(FString::Printf(TEXT("The area changed since the preview (%d then, %d now). Look again before deleting."), Expect, F.Targets.Num()));
		}
		TMap<UClass*, int32> Items;
		if (RefundTo != TEXT("none")) Refund(W, F, Items);   // counted BEFORE dismantling, while the contents are there

		// Where crates go for "area": the middle of what's removed, at its lowest point (so they don't hang in the air).
		FVector Mid = FVector::ZeroVector;
		float Low = TNumericLimits<float>::Max();
		for (const FTarget& T : F.Targets) { Mid += T.Loc; Low = FMath::Min(Low, (float)T.Loc.Z); }
		if (F.Targets.Num()) { Mid /= F.Targets.Num(); Mid.Z = Low + 100.f; }

		// 1. Wires first (so poles/machines don't try to tidy wires that are already gone), then other actors.
		int32 Removed = 0;
		F.Targets.StableSort([](const FTarget& L, const FTarget& R)
		{
			const bool LW = L.Actor.IsValid() && L.Actor->IsA<AFGBuildableWire>();
			const bool RW = R.Actor.IsValid() && R.Actor->IsA<AFGBuildableWire>();
			return LW && !RW;
		});
		for (const FTarget& T : F.Targets)
		{
			AFGBuildable* B = T.Actor.Get();
			if (!IsValid(B) || B->GetIsDismantled() || B->IsPendingKillPending()) continue;   // went with something else
			IFGDismantleInterface::Execute_Dismantle(B);   // the game's own dismantle: unhooks power, belts, trains
			++Removed;
		}
		// 2. Lightweights, highest index first per class so removing one never moves the next one we want.
		if (AFGLightweightBuildableSubsystem* Light = AFGLightweightBuildableSubsystem::Get(W))
		{
			TMap<UClass*, TArray<int32>> ByClass;
			for (const FTarget& T : F.Targets) if (T.LightClass) ByClass.FindOrAdd(T.LightClass).Add(T.LightIndex);
			for (TPair<UClass*, TArray<int32>>& P : ByClass)
			{
				P.Value.Sort([](int32 L, int32 R) { return L > R; });
				for (int32 Index : P.Value) { Light->RemoveByInstanceIndex(P.Key, Index); ++Removed; }
			}
		}

		// 3. The refund.
		int32 ToInv = 0, ToCrates = 0, Crates = 0;
		if (Items.Num()) Deliver(W, Ch, Mid, Items, ToInv, ToCrates, Crates);

		OutRemoved = Removed;
		Root->SetBoolField(TEXT("ok"), true);
		Root->SetNumberField(TEXT("removed"), Removed);
		Root->SetStringField(TEXT("save"), SaveName);
		Root->SetStringField(TEXT("refundTo"), RefundTo);
		Root->SetArrayField(TEXT("refund"), ItemList(Items));
		Root->SetNumberField(TEXT("toInventory"), ToInv);
		Root->SetNumberField(TEXT("toCrates"), ToCrates);
		Root->SetNumberField(TEXT("crates"), Crates);
		return AdminJson(Root);
	}

	// ---------------------------------------------------------------- history (what can be undone)
	//
	// Saved/AceStats/area_deletes.json: [{at, save, removed, refundTo, area, undone}], oldest first, last 50 kept.
	// Undo only loads a save named in here, so the route can't be used to load any save on the server.

	FCriticalSection GHistoryLock;
	FString HistoryFile() { return FPaths::ProjectSavedDir() / TEXT("AceStats") / TEXT("area_deletes.json"); }

	TArray<TSharedPtr<FJsonValue>> LoadHistory()
	{
		FString Text;
		TArray<TSharedPtr<FJsonValue>> List;
		if (FFileHelper::LoadFileToString(Text, *HistoryFile())) FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), List);
		return List;
	}

	void SaveHistory(TArray<TSharedPtr<FJsonValue>>& List)
	{
		if (List.Num() > 50) List.RemoveAt(0, List.Num() - 50);
		FString Out;
		FJsonSerializer::Serialize(List, TJsonWriterFactory<>::Create(&Out));
		IFileManager::Get().MakeDirectory(*FPaths::GetPath(HistoryFile()), true);
		FFileHelper::SaveStringToFile(Out, *HistoryFile(), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	}

	void AddHistory(const FString& SaveName, int32 Removed, const FString& RefundTo, const FArea& A)
	{
		FScopeLock Lock(&GHistoryLock);
		TArray<TSharedPtr<FJsonValue>> List = LoadHistory();
		TSharedRef<FJsonObject> O = MakeShared<FJsonObject>();
		O->SetNumberField(TEXT("at"), static_cast<double>(FDateTime::UtcNow().ToUnixTimestamp()));
		O->SetStringField(TEXT("save"), SaveName);
		O->SetNumberField(TEXT("removed"), Removed);
		O->SetStringField(TEXT("refundTo"), RefundTo);
		O->SetObjectField(TEXT("area"), AreaJson(A));
		O->SetBoolField(TEXT("undone"), false);
		List.Add(MakeShared<FJsonValueObject>(O));
		SaveHistory(List);
	}

	/** True if SaveName is one of our safety saves; marks it undone when bMark. */
	bool InHistory(const FString& SaveName, bool bMark)
	{
		FScopeLock Lock(&GHistoryLock);
		TArray<TSharedPtr<FJsonValue>> List = LoadHistory();
		for (const TSharedPtr<FJsonValue>& V : List)
		{
			const TSharedPtr<FJsonObject>* O = nullptr;
			if (!V->TryGetObject(O) || (*O)->GetStringField(TEXT("save")) != SaveName) continue;
			if (bMark) { (*O)->SetBoolField(TEXT("undone"), true); SaveHistory(List); }
			return true;
		}
		return false;
	}

	FString HistoryJson()
	{
		FScopeLock Lock(&GHistoryLock);
		TArray<TSharedPtr<FJsonValue>> List = LoadHistory();
		Algo::Reverse(List);   // newest first
		TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
		Root->SetBoolField(TEXT("ok"), true);
		Root->SetArrayField(TEXT("list"), List);
		return AdminJson(Root);
	}

	// ---------------------------------------------------------------- saving and loading

	/** 0 = writing, 1 = written, 2 = failed. One save at a time (bBusy). */
	std::atomic<int32> GSaveState{0};
	std::atomic<bool> bBusy{false};

	/** Web thread: asks the game to save as SaveName and waits for it to be written (up to 60 s). */
	bool SafetySave(const FString& SaveName)
	{
		GSaveState = 0;
		FString Started;
		const bool bAsked = OnGameThread([SaveName](UAceStatsController& C)
		{
			UWorld* W = C.World.Get();
			UFGSaveSession* Session = W ? UFGSaveSession::Get(W) : nullptr;
			if (!Session) return FString(TEXT("no"));
			Session->SaveGame(SaveName, FOnSaveGameComplete::CreateLambda([SaveName](bool bOk, const FText& Error, void*)
			{
				GSaveState = bOk ? 1 : 2;
				UE_LOG(LogAceStats, Display, TEXT("ACE Stats: safety save %s %s %s"), *SaveName, bOk ? TEXT("written") : TEXT("FAILED"), *Error.ToString());
			}), nullptr);
			return FString(TEXT("yes"));
		}, Started);
		if (!bAsked || Started != TEXT("yes")) return false;
		for (int32 Waited = 0; GSaveState == 0 && Waited < 600; ++Waited) FPlatformProcess::Sleep(0.1f);
		return GSaveState == 1;
	}

	/** Game thread, a moment after the answer has gone out: loads SaveName the way the server's own LoadGame API does. */
	void LoadLater(const FString& SaveName)
	{
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([SaveName](float)
		{
			for (TObjectIterator<UFGServerSaveGameController> It; It; ++It)
			{
				if (It->HasAnyFlags(RF_ClassDefaultObject | RF_ArchetypeObject) || !IsValid(*It)) continue;
				// bEnableAdvancedGameSettings = false: keeps achievements on, as with every ACE admin tool.
				const FFGServerErrorResponse R = It->Handler_LoadGame(SaveName, false);
				UE_LOG(LogAceStats, Display, TEXT("ACE Stats: undo area delete, loading %s: %s"), *SaveName, R.ErrorCode.IsEmpty() ? TEXT("started") : *R.ErrorMessage);
				return false;
			}
			UE_LOG(LogAceStats, Error, TEXT("ACE Stats: undo area delete: the server's save controller wasn't found, %s not loaded"), *SaveName);
			return false;
		}), 2.f);
	}

	/** Reads the box from a request body. False (with OutError) if it isn't a usable box. */
	bool ReadArea(const TSharedPtr<FJsonObject>& Body, FArea& A, TSet<FString>& Skip, FString& OutError)
	{
		double X1, Y1, X2, Y2;
		if (!Body.IsValid() || !Body->TryGetNumberField(TEXT("x1"), X1) || !Body->TryGetNumberField(TEXT("y1"), Y1)
			|| !Body->TryGetNumberField(TEXT("x2"), X2) || !Body->TryGetNumberField(TEXT("y2"), Y2))
		{
			OutError = TEXT("Send the box: {x1, y1, x2, y2} in game cm");
			return false;
		}
		A.X1 = FMath::Min(X1, X2); A.X2 = FMath::Max(X1, X2);
		A.Y1 = FMath::Min(Y1, Y2); A.Y2 = FMath::Max(Y1, Y2);
		if (A.X2 - A.X1 < 100 || A.Y2 - A.Y1 < 100) { OutError = TEXT("The box is too small (under 1 m)"); return false; }
		double ZMin = -1e9, ZMax = 1e9;
		const bool bMin = Body->TryGetNumberField(TEXT("zMin"), ZMin), bMax = Body->TryGetNumberField(TEXT("zMax"), ZMax);
		A.bHasZ = bMin || bMax;
		A.ZMin = bMin ? ZMin : -1e9;
		A.ZMax = bMax ? ZMax : 1e9;
		if (A.bHasZ && A.ZMin > A.ZMax) Swap(A.ZMin, A.ZMax);
		Body->TryGetBoolField(TEXT("edges"), A.bEdges);
		const TArray<TSharedPtr<FJsonValue>>* SkipList = nullptr;
		if (Body->TryGetArrayField(TEXT("skip"), SkipList))
		{
			for (const TSharedPtr<FJsonValue>& V : *SkipList) Skip.Add(V->AsString());
		}
		return true;
	}

	FString AreaText(const FArea& A)
	{
		return FString::Printf(TEXT("%.0f,%.0f to %.0f,%.0f m"), A.X1 / 100, A.Y1 / 100, A.X2 / 100, A.Y2 / 100);
	}
}

using namespace AceArea;

bool AceStatsAreaRoute(const FAceHttpRequest& Request, FAceHttpResponse& Response)
{
	FString Path = Request.Path;
	while (Path.Len() > 1 && Path.EndsWith(TEXT("/"))) Path.LeftChopInline(1);
	if (!Path.StartsWith(TEXT("/api/admin/area"))) return false;
	Response.Extra.Add(TEXT("X-Robots-Tag: noindex"));
	if (!Authorise(Request, Response)) return true;
	const bool bGet = Request.Method == TEXT("GET"), bPost = Request.Method == TEXT("POST");
	const FString Ip = ClientOf(Request);
	FString Json;

	if (Path == TEXT("/api/admin/area/history") && bGet)
	{
		Response.SetText(HistoryJson());
		return true;
	}

	if (Path == TEXT("/api/admin/area/preview") && bPost)
	{
		FArea A; TSet<FString> Skip; FString Error;
		if (!ReadArea(ParseBody(Request), A, Skip, Error)) { Response.Error(400, Error); return true; }
		if (!OnGameThread([A, Skip](UAceStatsController& C) { return PreviewJson(C.World.Get(), A, Skip); }, Json))
		{
			Response.Error(503, TEXT("The game didn't answer"));
			return true;
		}
		Response.SetText(Json);
		return true;
	}

	if (Path == TEXT("/api/admin/area/delete") && bPost)
	{
		const TSharedPtr<FJsonObject> Body = ParseBody(Request);
		FArea A; TSet<FString> Skip; FString Error;
		if (!ReadArea(Body, A, Skip, Error)) { Response.Error(400, Error); return true; }
		double Expect = -1;
		if (!Body->TryGetNumberField(TEXT("expect"), Expect) || Expect < 1) { Response.Error(400, TEXT("Preview first, then send expect: <total from the preview>")); return true; }
		FString RefundTo = TEXT("area");
		Body->TryGetStringField(TEXT("refundTo"), RefundTo);
		RefundTo.TrimStartAndEndInline();
		if (RefundTo.IsEmpty()) RefundTo = TEXT("area");

		if (bBusy.exchange(true)) { Response.Error(409, TEXT("Another delete or undo is running")); return true; }
		ON_SCOPE_EXIT { bBusy = false; };

		// 1. Safety save; nothing is touched unless it's written.
		const FString SaveName = FString::Printf(TEXT("BeforeAreaDelete_%s"), *FDateTime::Now().ToString(TEXT("%Y-%m-%d_%H-%M-%S")));
		if (!SafetySave(SaveName))
		{
			AceStatsAdminLog(TEXT("areadelete"), RefundTo, AreaText(A), 0, TEXT("safety save failed, nothing removed"));
			Response.Error(503, TEXT("The safety save didn't finish, so nothing was removed"));
			return true;
		}
		// 2. Take it down.
		int32 Removed = 0;
		const bool bDone = OnGameThread([A, Skip, RefundTo, Expect, SaveName, &Removed](UAceStatsController& C)
		{
			return DeleteJson(C, A, Skip, RefundTo, static_cast<int32>(Expect), SaveName, Removed);
		}, Json);
		if (!bDone) { Response.Error(503, TEXT("The game didn't answer in time; check the admin log and the map")); return true; }
		if (Removed > 0) AddHistory(SaveName, Removed, RefundTo, A);
		UE_LOG(LogAceStats, Display, TEXT("ACE Stats admin (%s): area delete %s: %d removed, refund to %s, save %s"), *Ip, *AreaText(A), Removed, *RefundTo, *SaveName);
		AceStatsAdminLog(TEXT("areadelete"), RefundTo, AreaText(A), Removed, Removed > 0 ? FString::Printf(TEXT("ok, undo save %s"), *SaveName) : TEXT("nothing removed"));
		Response.SetText(Json);
		return true;
	}

	if (Path == TEXT("/api/admin/area/undo") && bPost)
	{
		const TSharedPtr<FJsonObject> Body = ParseBody(Request);
		FString SaveName;
		if (!Body.IsValid() || !Body->TryGetStringField(TEXT("save"), SaveName) || !InHistory(SaveName, false))
		{
			Response.Error(400, TEXT("That isn't one of the area delete safety saves"));
			return true;
		}
		if (bBusy.exchange(true)) { Response.Error(409, TEXT("Another delete or undo is running")); return true; }
		ON_SCOPE_EXIT { bBusy = false; };

		// The world as it is now gets saved too, so going back can itself be undone (load BeforeUndo_ in the game).
		const FString NowSave = FString::Printf(TEXT("BeforeUndo_%s"), *FDateTime::Now().ToString(TEXT("%Y-%m-%d_%H-%M-%S")));
		if (!SafetySave(NowSave))
		{
			Response.Error(503, TEXT("Couldn't save the world as it is now, so nothing was loaded"));
			return true;
		}
		InHistory(SaveName, true);
		FString Ignored;
		OnGameThread([SaveName](UAceStatsController&) { LoadLater(SaveName); return FString(TEXT("ok")); }, Ignored);
		AceStatsAdminLog(TEXT("areaundo"), TEXT(""), SaveName, 0, FString::Printf(TEXT("loading; world before saved as %s"), *NowSave));
		UE_LOG(LogAceStats, Display, TEXT("ACE Stats admin (%s): undo area delete -> %s (now saved as %s)"), *Ip, *SaveName, *NowSave);
		TSharedRef<FJsonObject> Root = MakeShared<FJsonObject>();
		Root->SetBoolField(TEXT("ok"), true);
		Root->SetStringField(TEXT("save"), SaveName);
		Root->SetStringField(TEXT("nowSave"), NowSave);
		Root->SetStringField(TEXT("msg"), TEXT("Loading the save in 2 seconds. Everyone online will be sent back to the loading screen."));
		Response.SetText(AdminJson(Root));
		return true;
	}

	Response.Error(404, TEXT("Unknown area route"));
	return true;
}
