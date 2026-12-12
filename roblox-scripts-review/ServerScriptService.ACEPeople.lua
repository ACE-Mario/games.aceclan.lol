--!strict
-- ACE People: players from the web Hangout and Minecraft shown here as proper Roblox characters (R15 rigs with their
-- Hangout colours and a name tag), used by ACEWorldsServer (every Hangout room) and ACELinkServer (the build world).
--
-- The server only says where each one should be (attribute Target, a CFrame for the HumanoidRootPart) and what
-- they're doing (Moving 0..2.5, Emote + EmoteN). ACEPeopleClient glides them there and plays walk, idle, sit and
-- emote animations on each player's own screen, so they move smoothly however often the server updates.

local Players = game:GetService("Players")

local People = {}

local folder = workspace:FindFirstChild("ACEPeople") or Instance.new("Folder")
folder.Name = "ACEPeople"
folder.Parent = workspace

local TAG = {web = "Hangout", hangout = "Hangout", mc = "Minecraft", rbx = "Roblox"}
local TAG_COLOUR = {web = Color3.fromRGB(167, 139, 250), hangout = Color3.fromRGB(167, 139, 250),
	mc = Color3.fromRGB(110, 190, 80), rbx = Color3.fromRGB(240, 90, 90)}
local DEFAULT = {
	web = {body = "#7c3aed", accent = "#f4f1ea", skin = "#f1c27d"},
	mc = {body = "#3f8f3a", accent = "#3a2a1c", skin = "#e0ac7e"},
}

export type Info = {name: string, src: string, look: any?, cf: CFrame, m: number?, e: string?, en: number?}

local rigs: {[string]: Model} = {}

local function colour(hex: any, fallback: string): Color3
	local ok, c = pcall(Color3.fromHex, tostring(hex or fallback))
	return ok and c or Color3.fromHex(fallback)
end

local function make(key: string, info: Info): Model?
	local src = info.src == "hangout" and "web" or info.src
	local look = type(info.look) == "table" and info.look or {}
	local def = DEFAULT[src] or DEFAULT.web
	local body, accent, skin = colour(look.body, def.body), colour(look.accent, def.accent), colour(look.skin, def.skin)
	local desc = Instance.new("HumanoidDescription")
	desc.HeadColor, desc.LeftArmColor, desc.RightArmColor = skin, skin, skin
	desc.TorsoColor = body
	desc.LeftLegColor, desc.RightLegColor = accent, accent
	local ok, rig = pcall(Players.CreateHumanoidModelFromDescription, Players, desc, Enum.HumanoidRigType.R15)
	if not ok or not rig then return nil end
	rig.Name = info.name
	local hum = rig:FindFirstChildOfClass("Humanoid") :: Humanoid
	local root = rig:FindFirstChild("HumanoidRootPart") :: BasePart
	if not hum or not root then rig:Destroy() return nil end
	hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None
	hum.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff
	hum.BreakJointsOnDeath = false
	hum:SetStateEnabled(Enum.HumanoidStateType.Dead, false)
	for _, d in ipairs(rig:GetDescendants()) do
		if d:IsA("BasePart") then
			d.CanCollide = false
			d.CanTouch = false
			d.Massless = true
		end
	end
	root.Anchored = true
	-- a name tag: the world they're in, then their name
	local head = rig:FindFirstChild("Head") :: BasePart?
	local tag = Instance.new("BillboardGui")
	tag.Name = "Tag"
	tag.Size = UDim2.fromOffset(200, 44)
	tag.StudsOffset = Vector3.new(0, 2.4, 0)
	tag.MaxDistance = 90
	tag.LightInfluence = 0
	tag.Parent = head or root
	local world = Instance.new("TextLabel")
	world.Size = UDim2.new(1, 0, 0.38, 0)
	world.BackgroundTransparency = 1
	world.Font = Enum.Font.GothamBold
	world.TextScaled = true
	world.TextColor3 = TAG_COLOUR[src] or Color3.new(1, 1, 1)
	world.TextStrokeTransparency = 0.5
	world.Text = TAG[src] or src
	world.Parent = tag
	local name = Instance.new("TextLabel")
	name.Name = "Name"
	name.Position = UDim2.fromScale(0, 0.38)
	name.Size = UDim2.new(1, 0, 0.62, 0)
	name.BackgroundTransparency = 1
	name.Font = Enum.Font.GothamBold
	name.TextScaled = true
	name.TextColor3 = Color3.new(1, 1, 1)
	name.TextStrokeTransparency = 0.35
	name.Text = info.name
	name.Parent = tag
	-- feet to root: the root sits this far above the floor
	rig:SetAttribute("RootHeight", hum.HipHeight + root.Size.Y / 2)
	rig:SetAttribute("Key", key)
	rig:SetAttribute("Src", src)
	root.CFrame = info.cf + Vector3.new(0, hum.HipHeight + root.Size.Y / 2, 0)
	rig.Parent = folder
	return rig
end

-- Put someone where they are now (made the first time). info.cf: their feet, facing the way they look.
function People.place(key: string, info: Info)
	local rig = rigs[key]
	if rig and not rig.Parent then rig = nil end
	if not rig then
		rig = make(key, info)
		if not rig then return end
		rigs[key] = rig
	end
	local r = rig :: Model
	if r.Name ~= info.name then
		r.Name = info.name
		local label = r:FindFirstChild("Name", true)
		if label and label:IsA("TextLabel") then label.Text = info.name end
	end
	r:SetAttribute("Target", info.cf + Vector3.new(0, r:GetAttribute("RootHeight") or 3, 0))
	r:SetAttribute("Moving", info.m or 0)
	if info.e and info.en and info.en ~= r:GetAttribute("EmoteN") then
		r:SetAttribute("Emote", info.e)
		r:SetAttribute("EmoteN", info.en)
	end
end

-- Remove everyone whose key starts with prefix and isn't in keep
function People.sweep(prefix: string, keep: {[string]: boolean})
	for key, rig in pairs(rigs) do
		if string.sub(key, 1, #prefix) == prefix and not keep[key] then
			rig:Destroy()
			rigs[key] = nil
		end
	end
end

return People
