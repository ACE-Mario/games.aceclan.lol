-- ACE People on your screen: glides the web Hangout / Minecraft characters (workspace.ACEPeople, made by the server's
-- ACEPeople module) to where they are and plays their walk, idle, sit and emote animations. Also the shared chat:
-- lines from the Hangout and Minecraft show in Roblox chat, and what you say (and your emotes) go to the others.

local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local TextChatService = game:GetService("TextChatService")

local player = Players.LocalPlayer
local Link = RS:WaitForChild("ACELink")
local ChatRemote: RemoteEvent = Link:WaitForChild("ChatRemote")
local EmoteRemote: RemoteEvent = Link:WaitForChild("EmoteRemote")
local folder = workspace:WaitForChild("ACEPeople")

-- Roblox's own R15 animations (the default Animate script's)
local ANIM = {
	idle = "rbxassetid://507766388", walk = "rbxassetid://507777826", run = "rbxassetid://507767714",
	sit = "rbxassetid://2506281703", jump = "rbxassetid://507765000",
	wave = "rbxassetid://507770239", point = "rbxassetid://507770453", dance = "rbxassetid://507771019",
	cheer = "rbxassetid://507770677", laugh = "rbxassetid://507770818", gg = "rbxassetid://507770677",
}
local LOOPED = {idle = true, walk = true, run = true, sit = true, dance = true}

type Rig = {model: Model, root: BasePart, tracks: {[string]: AnimationTrack}, base: string?, emote: AnimationTrack?,
	emoteN: any, emoteUntil: number}
local rigs: {[Model]: Rig} = {}

local function track(r: Rig, name: string): AnimationTrack?
	local t = r.tracks[name]
	if t then return t end
	local hum = r.model:FindFirstChildOfClass("Humanoid")
	local animator = hum and (hum:FindFirstChildOfClass("Animator") or Instance.new("Animator", hum))
	if not animator then return nil end
	local a = Instance.new("Animation")
	a.AnimationId = ANIM[name]
	local ok, loaded = pcall(animator.LoadAnimation, animator, a)
	if not ok then return nil end
	loaded.Looped = LOOPED[name] == true
	loaded.Priority = (name == "idle" or name == "walk" or name == "run") and Enum.AnimationPriority.Core
		or Enum.AnimationPriority.Action
	r.tracks[name] = loaded
	return loaded
end

local function setBase(r: Rig, name: string, speed: number)
	if r.base ~= name then
		if r.base and r.tracks[r.base] then r.tracks[r.base]:Stop(0.25) end
		r.base = name
		local t = track(r, name)
		if t then t:Play(0.25) end
	end
	local t = r.tracks[name]
	if t and (name == "walk" or name == "run") then t:AdjustSpeed(math.clamp(speed, 0.6, 1.6)) end
end

local function add(m: Instance)
	if not m:IsA("Model") then return end
	local root = m:WaitForChild("HumanoidRootPart", 10) :: BasePart?
	if not root or not m.Parent then return end
	rigs[m] = {model = m, root = root, tracks = {}, base = nil, emote = nil, emoteN = m:GetAttribute("EmoteN"), emoteUntil = 0}
end
folder.ChildAdded:Connect(add)
folder.ChildRemoved:Connect(function(m) rigs[m :: Model] = nil end)
for _, m in ipairs(folder:GetChildren()) do task.spawn(add, m) end

RunService.RenderStepped:Connect(function(dt)
	local now = os.clock()
	for m, r in pairs(rigs) do
		local target = m:GetAttribute("Target")
		if typeof(target) == "CFrame" then
			local cur = r.root.CFrame
			local far = (cur.Position - target.Position).Magnitude
			if far > 40 then
				r.root.CFrame = target                         -- through a door: jump straight there
			else
				r.root.CFrame = cur:Lerp(target, math.clamp(dt * 8, 0, 1))
			end
		end
		local moving = tonumber(m:GetAttribute("Moving")) or 0
		local emote = m:GetAttribute("Emote")
		local en = m:GetAttribute("EmoteN")
		if en ~= r.emoteN then
			r.emoteN = en
			if r.emote then r.emote:Stop(0.2) r.emote = nil end
			if type(emote) == "string" and ANIM[emote] and emote ~= "sit" then
				local t = track(r, emote)
				if t then
					t:Play(0.2)
					r.emote = t
					r.emoteUntil = now + (emote == "dance" and 6 or 3)
				end
			end
		end
		if r.emote and (now > r.emoteUntil or moving > 0.2) then
			r.emote:Stop(0.3)
			r.emote = nil
		end
		if moving > 1.6 then setBase(r, "run", moving / 2)
		elseif moving > 0.15 then setBase(r, "walk", moving)
		elseif emote == "sit" then setBase(r, "sit", 1)
		else setBase(r, "idle", 1) end
	end
end)

-- ---- Chat -------------------------------------------------------------------------------------------------
local function channel(): TextChannel?
	local chans = TextChatService:FindFirstChild("TextChannels")
	return chans and chans:FindFirstChild("RBXGeneral") :: TextChannel?
end

local function esc(s: string): string
	return (string.gsub(string.gsub(string.gsub(s, "&", "&amp;"), "<", "&lt;"), ">", "&gt;"))
end

local COLOUR = {Hangout = "#a78bfa", Minecraft = "#6ebe50"}
ChatRemote.OnClientEvent:Connect(function(line)
	local ch = channel()
	if not ch or type(line) ~= "table" then return end
	local c = COLOUR[line.src] or "#dddddd"
	ch:DisplaySystemMessage(string.format('<font color="%s">[%s] %s:</font> %s', c, esc(tostring(line.src)),
		esc(tostring(line.by)), esc(tostring(line.text))))
end)

-- What you say in Roblox chat goes to the others (Roblox has filtered it; the server filters it again for everyone)
TextChatService.MessageReceived:Connect(function(msg: TextChatMessage)
	local src = msg.TextSource
	if src and src.UserId == player.UserId and msg.TextChannel and msg.TextChannel.Name == "RBXGeneral" then
		ChatRemote:FireServer(msg.Text)
	end
end)

-- ---- Your emotes go out too (the emote wheel, /e wave and friends, sitting) -----------------------------------
local BY_ID = {}
for name, id in pairs(ANIM) do
	if name ~= "idle" and name ~= "walk" and name ~= "run" and name ~= "sit" and name ~= "gg" and name ~= "jump" then
		BY_ID[string.match(id, "%d+")] = name
	end
end
-- Roblox's other default dance animations
BY_ID["507776043"] = "dance"
BY_ID["507777268"] = "dance"
BY_ID["507776879"] = "dance"
BY_ID["507777623"] = "dance"

local function watch(char: Model)
	local hum = char:WaitForChild("Humanoid", 10) :: Humanoid?
	local animator = hum and hum:WaitForChild("Animator", 10) :: Animator?
	if not animator then return end
	animator.AnimationPlayed:Connect(function(t: AnimationTrack)
		local id = t.Animation and string.match(t.Animation.AnimationId, "%d+")
		local name = id and BY_ID[id]
		if name then EmoteRemote:FireServer(name) end
	end)
end
if player.Character then task.spawn(watch, player.Character) end
player.CharacterAdded:Connect(watch)
