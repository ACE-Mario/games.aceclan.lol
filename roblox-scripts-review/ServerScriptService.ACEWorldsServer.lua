-- ACE Worlds: one clan world across the web Hangout, the clan Minecraft server and this Roblox experience
-- (server/worlds.py in the games repo, POST /api/worlds/sync, about twice a second while anyone is here).
--   people   Roblox players in the Hangout rooms go out (room, position in Hangout metres, walking, emotes); web and
--            Minecraft players come back and stand in our copy of their room as Roblox characters (ACEPeople).
--   chat     One channel: Roblox chat goes to the Hangout chat (and Minecraft); their lines show in Roblox chat.
--            Everything from outside goes through TextService before anyone here sees it.
--   tables   Live game tables (card room felts, casino tables, games being played) show on signs over the tables
--            and cabinets; ACEMenuClient reads them to sit you down at a felt's game.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local SS = game:GetService("ServerStorage")
local TextService = game:GetService("TextService")

local Link = RS:WaitForChild("ACELink")
local Shared = require(Link:WaitForChild("Shared"))
local People = require(script.Parent:WaitForChild("ACEPeople"))
local S = Shared.MAP_SCALE
local SERVER_ID = game.JobId ~= "" and game.JobId or ("studio-" .. HttpService:GenerateGUID(false))

local ChatRemote = Link:FindFirstChild("ChatRemote") or Instance.new("RemoteEvent")
ChatRemote.Name = "ChatRemote"
ChatRemote.Parent = Link
local EmoteRemote = Link:FindFirstChild("EmoteRemote") or Instance.new("RemoteEvent")
EmoteRemote.Name = "EmoteRemote"
EmoteRemote.Parent = Link

local function setting(name: string, default: string): string
	local v = SS:FindFirstChild(name)
	return (v and v:IsA("StringValue") and v.Value ~= "") and v.Value or default
end

local function post(path: string, body: any): (any, string?)
	local key = setting("ACELinkKey", "")
	if key == "" then return nil, "no key" end
	local ok, res = pcall(HttpService.RequestAsync, HttpService, {
		Url = setting("ACELinkURL", "https://play.aceclan.lol") .. path, Method = "POST",
		Headers = {["Content-Type"] = "application/json", ["X-ACE-Key"] = key},
		Body = HttpService:JSONEncode(body),
	})
	if not ok then return nil, "unreachable" end
	local okd, data = pcall(HttpService.JSONDecode, HttpService, res.Body)
	if not okd or type(data) ~= "table" or not res.Success then return nil, "HTTP " .. tostring(res.StatusCode) end
	return data, nil
end

-- ---- Filtering (strictest: broadcast to everyone) --------------------------------------------------------------
local filtered: {[string]: string} = {}
-- Roblox allows no off-site links anywhere: anything that looks like a web address or names a social app is hidden
-- before TextService even sees it
local LINK_WORDS = {"aceclan", "discord", "youtube", "youtu%.be", "twitch", "twitter", "facebook", "guilded", "tiktok",
	"instagram", "reddit", "http", "www%."}
local function unlink(text: string): string
	local low = string.lower(text)
	for _, w in ipairs(LINK_WORDS) do
		if string.find(low, w) then return "[link removed]" end
	end
	-- name.tld or name.tld/path
	local TLD = {com = 1, net = 1, org = 1, gg = 1, lol = 1, io = 1, tv = 1, co = 1, me = 1, app = 1, xyz = 1, uk = 1, au = 1}
	for tld in string.gmatch(low, "%w%.(%a+)") do
		if TLD[tld] then return "[link removed]" end
	end
	return text
end
local function filter(text: string, fromUserId: number?): string
	text = unlink(text)
	if text == "" or not string.find(text, "%a") then return text end
	local hit = filtered[text]
	if hit then return hit end
	local uid = fromUserId
	if not uid then
		local any = Players:GetPlayers()[1]
		uid = any and any.UserId or 1
	end
	local ok, res = pcall(function()
		return TextService:FilterStringAsync(text, uid, Enum.TextFilterContext.PublicChat):GetNonChatStringForBroadcastAsync()
	end)
	if ok and type(res) == "string" then
		if not fromUserId then filtered[text] = res end
		return res
	end
	return string.rep("#", math.min(#text, 12))
end

-- ---- Roblox players going out -------------------------------------------------------------------------------
local emotes: {[Player]: {string | number}} = {}
local outChat: {{any}} = {}
local chatBudget: {[Player]: number} = {}
local EMOTES = {wave = true, dance = true, cheer = true, laugh = true, gg = true, sit = true, jump = true, point = true}

EmoteRemote.OnServerEvent:Connect(function(player, e)
	if type(e) ~= "string" or not EMOTES[e] then return end
	local cur = emotes[player]
	emotes[player] = {e, (cur and cur[2] :: number or 0) + 1}
end)

ChatRemote.OnServerEvent:Connect(function(player, text)
	if type(text) ~= "string" then return end
	text = string.sub(string.gsub(text, "%s+", " "), 1, 140)
	if text == "" or string.sub(text, 1, 1) == "/" then return end      -- commands (/e wave) stay here
	local n = chatBudget[player] or 0
	if n >= 3 then return end
	chatBudget[player] = n + 1
	task.spawn(function()
		local clean = filter(text, player.UserId)
		table.insert(outChat, {id = tostring(player.UserId), name = player.DisplayName, text = clean,
			area = tostring(player:GetAttribute("Area") or "lounge")})
	end)
end)

Players.PlayerRemoving:Connect(function(p)
	emotes[p] = nil
	chatBudget[p] = nil
end)

local function roomOf(area: string): Model?
	local map = workspace:FindFirstChild("ACEMap")
	local r = map and map:FindFirstChild(area)
	return r and r:IsA("Model") and r or nil
end

local function lookOf(char: Model): any
	local function hex(name: string, fallback: string): string
		local p = char:FindFirstChild(name)
		return p and p:IsA("BasePart") and ("#" .. p.Color:ToHex()) or fallback
	end
	return {body = hex("UpperTorso", "#3a7bd5"), accent = hex("LeftUpperLeg", "#2a2a3a"), skin = hex("Head", "#f1c27d")}
end

local function myPeople(): {any}
	local out = {}
	for _, p in ipairs(Players:GetPlayers()) do
		local area = p:GetAttribute("Area")
		local char = p.Character
		local root = char and char:FindFirstChild("HumanoidRootPart") :: BasePart?
		local hum = char and char:FindFirstChildOfClass("Humanoid")
		local room = type(area) == "string" and roomOf(area) or nil
		if root and hum and room then
			local o = room:GetAttribute("Origin") :: Vector3
			local feet = root.Position - Vector3.new(0, hum.HipHeight + root.Size.Y / 2, 0)
			local r = (feet - o) / S
			local lv = root.CFrame.LookVector
			local speed = Vector3.new(root.AssemblyLinearVelocity.X, 0, root.AssemblyLinearVelocity.Z).Magnitude
			local entry: any = {id = tostring(p.UserId), name = p.DisplayName, look = lookOf(char), area = area,
				pos = {math.floor(r.X * 100) / 100, math.floor(r.Z * 100) / 100, math.floor(math.atan2(lv.X, lv.Z) * 1000) / 1000},
				y = math.max(0, math.floor(r.Y * 100) / 100), m = speed > 2 and math.min(2.5, math.floor(speed / 16 * 10) / 10) or 0}
			local e = emotes[p]
			if hum.SeatPart and (not e or e[1] ~= "sit") then
				emotes[p] = {"sit", (e and e[2] :: number or 0) + 1}
				e = emotes[p]
			end
			if e then entry.e, entry.en = e[1], e[2] end
			table.insert(out, entry)
		end
	end
	return out
end

-- ---- Everyone else coming in --------------------------------------------------------------------------------
local function showPeople(list: {any})
	local keep = {}
	for _, q in ipairs(list or {}) do
		if type(q) == "table" and type(q.pos) == "table" and q.a ~= "mcworld" then
			local room = roomOf(tostring(q.a or ""))
			if room then
				local key = "w:" .. tostring(q.src) .. ":" .. tostring(q.id)
				keep[key] = true
				local o = room:GetAttribute("Origin") :: Vector3
				local x, z, f = tonumber(q.pos[1]) or 0, tonumber(q.pos[2]) or 0, tonumber(q.pos[3]) or 0
				local feet = o + Vector3.new(x * S, (tonumber(q.y) or 0) * S, z * S)
				People.place(key, {name = filter(tostring(q.n or "Someone")), src = tostring(q.src or "web"), look = q.look,
					cf = CFrame.lookAt(feet, feet + Vector3.new(math.sin(f), 0, math.cos(f))), m = tonumber(q.m) or 0,
					e = q.e, en = tonumber(q.en)})
			end
		end
	end
	People.sweep("w:", keep)
end

local SRC_NAME = {web = "Hangout", mc = "Minecraft", rbx = "Roblox"}
local function showChat(lines: {any})
	for _, l in ipairs(lines or {}) do
		if type(l) == "table" and l.src ~= "rbx" then
			task.spawn(function()
				local who = filter(tostring(l.by or "Someone"))
				local text = filter(tostring(l.text or ""))
				ChatRemote:FireAllClients({src = SRC_NAME[l.src] or tostring(l.src), by = who, text = text})
			end)
		end
	end
end

-- Live tables: a sign over each table / cabinet that has a game on
local tablesV = -1
local function sign(part: BasePart, title: string, status: string, seats: string, live: boolean)
	local g = part:FindFirstChild("Live") :: BillboardGui?
	if not g then
		local ng = Instance.new("BillboardGui")
		ng.Name = "Live"
		ng.Size = UDim2.fromOffset(240, 84)
		ng.StudsOffset = Vector3.new(0, 7, 0)
		ng.MaxDistance = 70
		ng.LightInfluence = 0
		local f = Instance.new("Frame")
		f.Size = UDim2.fromScale(1, 1)
		f.BackgroundColor3 = Color3.fromRGB(23, 20, 31)
		f.BackgroundTransparency = 0.15
		f.Parent = ng
		Instance.new("UICorner", f).CornerRadius = UDim.new(0, 10)
		local stroke = Instance.new("UIStroke")
		stroke.Color = Color3.fromRGB(242, 182, 64)
		stroke.Transparency = 0.4
		stroke.Parent = f
		for i, nm in ipairs({"Title", "Status", "Seats"}) do
			local t = Instance.new("TextLabel")
			t.Name = nm
			t.BackgroundTransparency = 1
			t.Position = UDim2.new(0, 8, (i - 1) / 3, 2)
			t.Size = UDim2.new(1, -16, 1 / 3, -4)
			t.Font = i == 1 and Enum.Font.GothamBold or Enum.Font.GothamMedium
			t.TextScaled = true
			t.TextColor3 = i == 1 and Color3.fromRGB(242, 182, 64) or Color3.fromRGB(240, 236, 228)
			t.Parent = f
		end
		ng.Parent = part
		g = ng
	end
	local gui = g :: BillboardGui
	local f = gui:FindFirstChildOfClass("Frame") :: Frame
	local tl = f:FindFirstChild("Title") :: TextLabel
	local st = f:FindFirstChild("Status") :: TextLabel
	local se = f:FindFirstChild("Seats") :: TextLabel
	tl.Text = title
	st.Text = status
	se.Text = seats
	gui.Enabled = live
end

local function showTables(list: {any})
	if type(list) ~= "table" then return end
	local v = (list[1] and tonumber(list[1].v)) or 0
	if v == tablesV then return end
	tablesV = v
	Link:SetAttribute("Tables", HttpService:JSONEncode(list))
	local map = workspace:FindFirstChild("ACEMap")
	if not map then return end
	local uses = {}
	for _, d in ipairs(map:GetDescendants()) do
		if d.Name == "Use" and d:IsA("BasePart") then table.insert(uses, d) end
	end
	local lit = {}
	for _, t in ipairs(list) do
		if type(t) == "table" then
			local target: BasePart? = nil
			for _, u in ipairs(uses) do
				local room = u.Parent and u.Parent.Parent and u.Parent.Parent.Name
				if (t.table and t.area == "cardroom" and u:GetAttribute("Felt") == t.table and room == "cardroom")
					or (t.area == "casino" and t.room and u:GetAttribute("Room") == t.room and room == "casino")
					or (t.area == nil and t.game and u:GetAttribute("Game") == t.game and not lit[u] and room ~= "cardroom") then
					target = u
					break
				end
			end
			if target and not lit[target] then
				local seats = type(t.seats) == "table" and t.seats or {}
				local names = {}
				for i, n in ipairs(seats) do if i <= 5 then table.insert(names, filter(tostring(n))) end end
				local live = #seats > 0 or t.inGame == true
				lit[target] = live
				local watch = (tonumber(t.watchers) or 0) > 0 and ("  ·  " .. t.watchers .. " watching") or ""
				sign(target, filter(tostring(t.label or t.name or "")), filter(tostring(t.status or "")) .. watch,
					#names > 0 and table.concat(names, ", ") or "Walk up to play", live)
			end
		end
	end
	for _, u in ipairs(uses) do
		if lit[u] == nil then
			local g = u:FindFirstChild("Live")
			if g and g:IsA("BillboardGui") then g.Enabled = false end
		end
	end
end

-- Live screens (ACEScreensClient): who's where in the other worlds and the live tables, filtered, in Link.Live
local lastLive = ""
local function publishLive(people: {any}?, tables: {any}?, casino: any?)
	local out = {people = {}, tables = {}, casino = nil :: any}
	-- the casino screens: slots jackpot, High Rollers, big wins (names filtered); each player's own wallet goes on
	-- their Player (attributes CasinoBalance, CasinoNextPay, CasinoHourly)
	if type(casino) == "table" then
		local c = {jackpot = tonumber(casino.jackpot) or 0, leaders = {}, feed = {}}
		for i, l in ipairs(type(casino.leaders) == "table" and casino.leaders or {}) do
			if i <= 6 and type(l) == "table" then
				table.insert(c.leaders, {name = filter(tostring(l.name or "Someone")), balance = tonumber(l.balance) or 0})
			end
		end
		for i, f in ipairs(type(casino.feed) == "table" and casino.feed or {}) do
			if i <= 6 and type(f) == "table" then
				table.insert(c.feed, {name = filter(tostring(f.name or "Someone")), game = filter(tostring(f.game or "")),
					amount = tonumber(f.amount) or 0})
			end
		end
		out.casino = c
		local wallets = type(casino.wallets) == "table" and casino.wallets or {}
		for _, p in ipairs(Players:GetPlayers()) do
			local w = wallets[tostring(p.UserId)]
			if type(w) == "table" then
				p:SetAttribute("CasinoBalance", tonumber(w.balance) or 0)
				p:SetAttribute("CasinoNextPay", tonumber(w.nextPayIn) or 0)
				p:SetAttribute("CasinoHourly", tonumber(w.hourly) or 100)
			end
		end
	end
	for _, q in ipairs(people or {}) do
		if type(q) == "table" and q.src ~= "rbx" then
			table.insert(out.people, {n = filter(tostring(q.n or "Someone")), src = tostring(q.src or "web"), a = tostring(q.a or "")})
		end
	end
	for _, t in ipairs(tables or {}) do
		if type(t) == "table" then
			local seats = {}
			for i, n in ipairs(type(t.seats) == "table" and t.seats or {}) do
				if i <= 6 then table.insert(seats, filter(tostring(n))) end
			end
			table.insert(out.tables, {area = t.area, table = t.table, room = t.room, game = t.game,
				label = filter(tostring(t.label or t.name or "")), status = filter(tostring(t.status or "")),
				seats = seats, inGame = t.inGame == true, watchers = tonumber(t.watchers) or 0})
		end
	end
	local json = HttpService:JSONEncode(out)
	if json ~= lastLive then
		lastLive = json
		Link:SetAttribute("Live", json)
	end
end

-- ---- The loop -------------------------------------------------------------------------------------------------
local chatAck: number? = nil
local function loop()
	local failures = 0
	while true do
		task.wait(failures > 0 and math.min(10, failures * 2) or 0.5)
		for p in pairs(chatBudget) do chatBudget[p] = math.max(0, (chatBudget[p] or 0) - 0.25) end
		if #Players:GetPlayers() == 0 then continue end
		local map = workspace:FindFirstChild("ACEMap")
		if not map or not map:GetAttribute("Ready") then continue end
		local sending = outChat
		outChat = {}
		local data, err = post("/api/worlds/sync", {source = "rbx", server = SERVER_ID, chatAck = chatAck or HttpService:JSONDecode("null"),
			chat = sending, people = myPeople()})
		if not data then
			Link:SetAttribute("WorldsStatus", tostring(err))
			failures += 1
			for _, l in ipairs(sending) do table.insert(outChat, l) end     -- try them again next time
			continue
		end
		failures = 0
		Link:SetAttribute("WorldsStatus", "ok")
		if chatAck ~= nil then showChat(data.chat) end              -- the first answer: only where the chat is up to
		chatAck = tonumber(data.chatAck) or chatAck
		showPeople(data.people)
		showTables(data.tables)
		publishLive(data.people, data.tables, data.casino)
	end
end

task.spawn(loop)
