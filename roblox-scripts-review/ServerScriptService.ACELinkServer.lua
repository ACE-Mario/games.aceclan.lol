-- ACE Link: this Roblox experience as a second way into the ACE Hangout.
--
-- Talks to the ACE games server (play.aceclan.lol) with HttpService polling; Roblox can't take incoming connections:
--   /api/bridge/poll    the games menus: Roblox players sit in the same poker, casino, trivia, Bingo and Crown Quest
--                       rooms as browser players (about once a second while anyone is using a menu)
--   /api/rbxlink/sync   the shared build world: the Hangout's Minecraft World room, synced both ways (twice a second)
-- Two calls a second at most, far under Roblox's 500 requests a minute per server.
--
-- Setup: ServerStorage.ACELinkKey = the link key (server/saved/mclink/key.txt on the clan PC),
--        ServerStorage.ACELinkURL = the games server (https://play.aceclan.lol), Game Settings > Security > Allow HTTP.
-- Text from outside Roblox (names, Bingo predictions, answers) is passed through TextService before anyone sees it.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local SS = game:GetService("ServerStorage")
local TextService = game:GetService("TextService")
local TweenService = game:GetService("TweenService")

local Link = RS:WaitForChild("ACELink")
local Shared = require(Link:WaitForChild("Shared"))
local MenuRemote: RemoteEvent = Link:WaitForChild("MenuRemote")
local BuildRemote: RemoteEvent = Link:WaitForChild("BuildRemote")

local SERVER_ID = game.JobId ~= "" and game.JobId or ("studio-" .. HttpService:GenerateGUID(false))
local B = Shared.BLOCK

local function setting(name: string, default: string): string
	local v = SS:FindFirstChild(name)
	return (v and v:IsA("StringValue") and v.Value ~= "") and v.Value or default
end

local function post(path: string, body: any): (any, string?)
	local key = setting("ACELinkKey", "")
	if key == "" then
		return nil, "The link key isn't set (ServerStorage.ACELinkKey)."
	end
	local ok, res = pcall(HttpService.RequestAsync, HttpService, {
		Url = setting("ACELinkURL", "https://play.aceclan.lol") .. path,
		Method = "POST",
		Headers = {["Content-Type"] = "application/json", ["X-ACE-Key"] = key},
		Body = HttpService:JSONEncode(body),
	})
	if not ok then
		return nil, "The games server can't be reached."
	end
	local okd, data = pcall(HttpService.JSONDecode, HttpService, res.Body)
	if not okd or type(data) ~= "table" then
		return nil, "The games server is offline (HTTP " .. tostring(res.StatusCode) .. ")."
	end
	if not res.Success then
		return nil, tostring(data.error or ("HTTP " .. res.StatusCode))
	end
	return data, nil
end

-- ---- Text filtering --------------------------------------------------------------------------------------------
-- Everything shown that came from outside goes through TextService (strictest, broadcast), cached by text.
local filtered: {[string]: string} = {}
local filtering: {[string]: boolean} = {}

-- Roblox allows no off-site links anywhere: text that is or names a website or social app never reaches a player
local LINK_WORDS = {"aceclan", "discord", "youtube", "youtu%.be", "twitch", "twitter", "facebook", "guilded", "tiktok",
	"instagram", "reddit", "http", "www%."}
local TLD = {com = 1, net = 1, org = 1, gg = 1, lol = 1, io = 1, tv = 1, co = 1, me = 1, app = 1, xyz = 1, uk = 1, au = 1}
local function hasLink(text: string): boolean
	local low = string.lower(text)
	for _, w in ipairs(LINK_WORDS) do
		if string.find(low, w) then return true end
	end
	for tld in string.gmatch(low, "%w%.(%a+)") do
		if TLD[tld] then return true end
	end
	return false
end

local function filterNow(text: string, fromUserId: number): string
	if text == "" or not string.find(text, "%a") then return text end
	local hit = filtered[text]
	if hit then return hit end
	if hasLink(text) then
		filtered[text] = "[link removed]"
		return filtered[text]
	end
	local ok, res = pcall(function()
		local r = TextService:FilterStringAsync(text, fromUserId, Enum.TextFilterContext.PublicChat)
		return r:GetNonChatStringForBroadcastAsync()
	end)
	if ok and type(res) == "string" then
		filtered[text] = res
		return res
	end
	return string.rep("#", math.min(#text, 12))
end

-- Keys whose values are codes, not text people wrote (never filtered)
local RAW = {act = true, c = true, tone = true, kind = true, key = true, room = true, game = true, id = true, prefix = true}

-- Filter every string in a menu (in parallel, cached), then hand back a copy.
local function filterMenu(menu: any, viewer: Player): any
	local strings: {[string]: boolean} = {}
	local function collect(v: any)
		if type(v) == "string" then
			if filtered[v] == nil then strings[v] = true end
		elseif type(v) == "table" then
			for k, x in pairs(v) do
				if k == "choices" and type(x) == "table" then
					for _, c in ipairs(x) do if type(c) == "table" then collect(c[2]) end end
				elseif not RAW[k] then
					collect(x)
				end
			end
		end
	end
	collect(menu)
	local pending = 0
	for s in pairs(strings) do
		if not filtering[s] then
			filtering[s] = true
			pending += 1
			task.spawn(function()
				filterNow(s, viewer.UserId)
				filtering[s] = nil
				pending -= 1
			end)
		end
	end
	local waited = 0
	while pending > 0 and waited < 4 do
		waited += task.wait(0.05)
	end
	local function copy(v: any, k: any): any
		if type(v) == "string" then
			if RAW[k] then return v end
			return filtered[v] or (string.find(v, "%a") and string.rep("#", math.min(#v, 12))) or v
		elseif type(v) == "table" then
			if k == "act" then return v end
			if k == "choices" then
				local t = {}
				for i, c in ipairs(v) do t[i] = {c[1], copy(c[2], "label")} end
				return t
			end
			local t = {}
			for kk, x in pairs(v) do t[kk] = copy(x, kk) end
			return t
		end
		return v
	end
	return copy(menu, nil)
end

-- ---- Games menus (/api/bridge/poll) ----------------------------------------------------------------------------
local menuOpen: {[Player]: boolean} = {}
local inRoom: {[Player]: boolean} = {}
local have: {[string]: number} = {}
local ops: {{player: Player, op: any}} = {}
local opBudget: {[Player]: number} = {}
local lastLobby = 0
local ALLOWED_OPS = {create = true, join = true, action = true, leave = true}

local function cleanOp(player: Player, op: any): any?
	if type(op) ~= "table" or not ALLOWED_OPS[op.op] then return nil end
	local ok, encoded = pcall(HttpService.JSONEncode, HttpService, op)
	if not ok or #encoded > 2000 then return nil end
	local out = HttpService:JSONDecode(encoded)
	out.p = tostring(player.UserId)
	-- Text a Roblox player typed (a Big Board answer, a Bingo prediction, a card name) is filtered before it leaves
	local function scrub(t: any)
		for k, v in pairs(t) do
			if type(v) == "table" then scrub(v)
			elseif type(v) == "string" and (k == "text" or k == "name") then t[k] = filterNow(v, player.UserId) end
		end
	end
	scrub(out)
	return out
end

MenuRemote.OnServerEvent:Connect(function(player: Player, kind: any, op: any)
	if kind == "open" then
		menuOpen[player] = true
		have[tostring(player.UserId)] = nil          -- send them their current menu again
		lastLobby = 0
	elseif kind == "close" then
		menuOpen[player] = nil
	elseif kind == "op" then
		local budget = opBudget[player] or 0
		if budget >= 8 then
			MenuRemote:FireClient(player, "toast", "Slow down a little.")
			return
		end
		opBudget[player] = budget + 1
		task.spawn(function()
			local clean = cleanOp(player, op)
			if clean then table.insert(ops, {player = player, op = clean}) end
		end)
	end
end)

Players.PlayerRemoving:Connect(function(player)
	menuOpen[player] = nil
	inRoom[player] = nil
	opBudget[player] = nil
	have[tostring(player.UserId)] = nil
end)

local function menuLoop()
	local quietFor = 0
	while true do
		task.wait(1)
		for p in pairs(opBudget) do opBudget[p] = 0 end
		local active = #ops > 0 or next(menuOpen) ~= nil or next(inRoom) ~= nil
		quietFor += 1
		if not active and quietFor < 15 then continue end
		quietFor = 0
		local list = {}
		for _, p in ipairs(Players:GetPlayers()) do
			table.insert(list, {id = tostring(p.UserId), name = p.DisplayName})
		end
		if #list == 0 then continue end
		local sending = ops
		ops = {}
		local body = {source = "rbx", server = SERVER_ID, players = list, have = have, ops = {}}
		for i, o in ipairs(sending) do body.ops[i] = o.op end
		local wantLobby = next(menuOpen) ~= nil and os.clock() - lastLobby > 3
		if wantLobby then
			body.lobby = true
			lastLobby = os.clock()
		end
		local data, err = post("/api/bridge/poll", body)
		if not data then
			for p in pairs(menuOpen) do MenuRemote:FireClient(p, "offline", err) end
			continue
		end
		for i, r in ipairs(data.results or {}) do
			local o = sending[i]
			if o and o.player.Parent and type(r) == "table" and r.error then
				MenuRemote:FireClient(o.player, "toast", filterNow(tostring(r.error), o.player.UserId))
			end
		end
		for id, st in pairs(data.states or {}) do
			local p = Players:GetPlayerByUserId(tonumber(id) or 0)
			if p then
				have[id] = st.v
				inRoom[p] = st.room ~= nil or nil
				task.spawn(function()
					local menu = st.menu and filterMenu(st.menu, p) or nil
					if p.Parent then MenuRemote:FireClient(p, "state", {room = st.room, game = st.game, menu = menu}) end
				end)
			end
		end
		if data.lobby then
			for p in pairs(menuOpen) do
				task.spawn(function()
					local lobby = filterMenu(data.lobby, p)
					if p.Parent then MenuRemote:FireClient(p, "lobby", lobby) end
				end)
			end
		end
	end
end

-- ---- Shared build world (/api/rbxlink/sync) --------------------------------------------------------------------
local worldFolder = workspace:FindFirstChild("ACEBuildWorld") or Instance.new("Folder")
worldFolder.Name = "ACEBuildWorld"
worldFolder.Parent = workspace
local blocksFolder = worldFolder:FindFirstChild("Blocks") or Instance.new("Folder")
blocksFolder.Name = "Blocks"
blocksFolder.Parent = worldFolder
local peopleFolder = worldFolder:FindFirstChild("People") or Instance.new("Folder")
peopleFolder.Name = "People"
peopleFolder.Parent = worldFolder

local W = {sx = 0, sy = 0, sz = 0, palette = {} :: {string}, index = {} :: {[string]: number}, cells = nil :: buffer?,
	epoch = -1, seq = 0, online = false, ready = false}
local rowParts: {[number]: {BasePart}} = {}
local changes: {{any}} = {}
local editBudget: {[Player]: number} = {}
worldFolder:SetAttribute("Online", false)
worldFolder:SetAttribute("Ready", false)

local function cellIndex(x: number, y: number, z: number): number
	return (y * W.sz + z) * W.sx + x
end

local function inside(x: number, y: number, z: number): boolean
	return x >= 0 and y >= 0 and z >= 0 and x < W.sx and y < W.sy and z < W.sz
end

local function getState(x: number, y: number, z: number): string
	if not W.cells or not inside(x, y, z) then return "minecraft:air" end
	return W.palette[buffer.readu16(W.cells, cellIndex(x, y, z) * 2) + 1] or "minecraft:air"
end

local function setState(x: number, y: number, z: number, state: string)
	if not W.cells or not inside(x, y, z) then return end
	local i = W.index[state]
	if not i then
		table.insert(W.palette, state)
		i = #W.palette - 1
		W.index[state] = i
	end
	buffer.writeu16(W.cells, cellIndex(x, y, z) * 2, i)
end

local function occludedAt(x: number, y: number, z: number): boolean
	return inside(x, y, z) and Shared.occludes(getState(x, y, z))
end

local function makePart(state: string, x0: number, x1: number, y: number, z: number): BasePart?
	local look = Shared.look(state)
	if look.hidden then return nil end
	local len = (x1 - x0 + 1) * B
	local size, offset = Vector3.new(len, B, B), Vector3.zero
	if look.shape == "slab" then size = Vector3.new(len, B / 2, B); offset = Vector3.new(0, -B / 4, 0)
	elseif look.shape == "slabtop" then size = Vector3.new(len, B / 2, B); offset = Vector3.new(0, B / 4, 0)
	elseif look.shape == "carpet" then size = Vector3.new(len, B / 12, B); offset = Vector3.new(0, -B / 2 + B / 24, 0)
	elseif look.shape == "thin" then size = Vector3.new(len, B, B / 6)
	elseif look.shape == "post" then size = Vector3.new(math.max(len - B * 0.6, B * 0.4), B, B * 0.4)
	elseif look.shape == "small" then size = Vector3.new(B * 0.3, B * 0.5, B * 0.3); offset = Vector3.new(0, -B / 4, 0)
	elseif look.shape == "plant" then size = Vector3.new(B * 0.7, B * 0.6, B * 0.7); offset = Vector3.new(0, -B / 5, 0) end
	local a, b = Shared.cellToWorld(x0, y, z), Shared.cellToWorld(x1, y, z)
	local p = Instance.new("Part")
	p.Anchored = true
	p.Size = size
	p.Position = (a + b) / 2 + offset
	p.Color = look.colour
	p.Material = look.material
	p.Transparency = look.transparency
	p.CanCollide = look.solid
	p.CastShadow = look.transparency < 0.5
	p.TopSurface = Enum.SurfaceType.Smooth
	p.BottomSurface = Enum.SurfaceType.Smooth
	p:SetAttribute("Block", state)
	if look.material == Enum.Material.Neon and look.shape == "small" then
		local light = Instance.new("PointLight")
		light.Range = 14
		light.Color = look.colour
		light.Parent = p
	end
	return p
end

-- One row of blocks (all x for a y, z), drawn as runs of the same block; runs nobody can see are skipped.
local function buildRow(y: number, z: number, parent: Instance?)
	local key = y * W.sz + z
	for _, p in ipairs(rowParts[key] or {}) do p:Destroy() end
	local list = {}
	rowParts[key] = list
	local x = 0
	while x < W.sx do
		local state = getState(x, y, z)
		local x1 = x
		local look = Shared.look(state)
		local mergeable = look.shape == "full" or look.shape == "slab" or look.shape == "slabtop" or look.shape == "carpet"
		while mergeable and x1 + 1 < W.sx and getState(x1 + 1, y, z) == state do x1 += 1 end
		if not look.hidden then
			local seen = not Shared.occludes(state)
			if not seen then
				if not occludedAt(x - 1, y, z) or not occludedAt(x1 + 1, y, z) then seen = true end
				local i = x
				while not seen and i <= x1 do
					if not occludedAt(i, y + 1, z) or not occludedAt(i, y - 1, z) or not occludedAt(i, y, z + 1)
						or not occludedAt(i, y, z - 1) or y == 0 then
						seen = true
					end
					i += 1
				end
			end
			if seen then
				local part = makePart(state, x, x1, y, z)
				if part then
					part.Parent = parent or blocksFolder
					table.insert(list, part)
				end
			end
		end
		x = x1 + 1
	end
end

local function rebuildAround(x: number, y: number, z: number)
	buildRow(y, z)
	if y > 0 then buildRow(y - 1, z) end
	if y + 1 < W.sy then buildRow(y + 1, z) end
	if z > 0 then buildRow(y, z - 1) end
	if z + 1 < W.sz then buildRow(y, z + 1) end
end

local function decodeWorld(world: any): boolean
	local size, palette = world.size, world.palette
	if type(size) ~= "table" or type(palette) ~= "table" then return false end
	local sx, sy, sz = size[1], size[2], size[3]
	local total = sx * sy * sz
	local ok, raw = pcall(function()
		return game:GetService("EncodingService"):Base64Decode(buffer.fromstring(world.rle))
	end)
	if not ok then return false end
	local cells = buffer.create(total * 2)
	local n, p, i = buffer.len(raw), 0, 0
	local function varint(): number
		local v, s = 0, 0
		while p < n do
			local b = buffer.readu8(raw, p)
			p += 1
			v += bit32.lshift(bit32.band(b, 127), s)
			s += 7
			if b < 128 then return v end
		end
		return v
	end
	while p < n and i < total do
		local v, k = varint(), varint()
		if v ~= 0 then
			for q = i, math.min(total, i + k) - 1 do buffer.writeu16(cells, q * 2, v) end
		end
		i += k
	end
	W.sx, W.sy, W.sz = sx, sy, sz
	W.palette = table.clone(palette)
	W.index = {}
	for j, s in ipairs(W.palette) do W.index[s] = j - 1 end
	W.cells = cells
	return true
end

local function buildAll()
	blocksFolder:ClearAllChildren()
	table.clear(rowParts)
	local floor = worldFolder:FindFirstChild("Footprint") or Instance.new("Part")
	floor.Name = "Footprint"
	floor.Anchored = true
	floor.Size = Vector3.new(W.sx * B + 4, 0.4, W.sz * B + 4)
	floor.Position = Shared.ORIGIN + Vector3.new(W.sx * B / 2, 0.05, W.sz * B / 2)
	floor.Color = Color3.fromRGB(40, 36, 52)
	floor.Material = Enum.Material.SmoothPlastic
	floor.Parent = worldFolder
	local made = 0
	for y = 0, W.sy - 1 do
		local chunk = Instance.new("Folder")
		chunk.Name = "Layer" .. y
		for z = 0, W.sz - 1 do
			buildRow(y, z, chunk)
		end
		local parts = chunk:GetChildren()
		made += #parts
		chunk.Parent = blocksFolder
		task.wait()
	end
	-- rows built into a layer folder: keep rowParts pointing at them (rebuildAround parents new ones to blocksFolder)
	worldFolder:SetAttribute("Size", Vector3.new(W.sx, W.sy, W.sz))
	worldFolder:SetAttribute("Parts", made)
end

-- People from the Hangout and Minecraft, as Roblox characters (ACEPeople) standing in the build world
local People = require(script.Parent:WaitForChild("ACEPeople"))

local function updatePeople(people: {any})
	local keep = {}
	for _, q in ipairs(people or {}) do
		if type(q) == "table" and q.n then
			local src = tostring(q.src or "hangout")
			local key = "b:" .. src .. ":" .. tostring(q.n)
			keep[key] = true
			local name = filtered[tostring(q.n)] or filterNow(tostring(q.n), (Players:GetPlayers()[1] or {UserId = 1}).UserId)
			local feet = Shared.ORIGIN + Vector3.new((tonumber(q.x) or 0) * B, (tonumber(q.y) or 0) * B, (tonumber(q.z) or 0) * B)
			local look = type(q.look) == "table" and q.look or (type(q.c) == "string" and {body = q.c} or nil)
			People.place(key, {name = name, src = src, look = look, cf = Shared.yawToCFrame(feet, tonumber(q.f) or 0),
				m = tonumber(q.m) or 0, e = q.e, en = tonumber(q.en)})
		end
	end
	People.sweep("b:", keep)
end

-- Roblox players inside the build world, in block units, for the Hangout and Minecraft
local function playersInWorld(): {any}
	local out = {}
	if W.sx == 0 then return out end
	for _, p in ipairs(Players:GetPlayers()) do
		local char = p.Character
		local root = char and char:FindFirstChild("HumanoidRootPart") :: BasePart?
		local hum = char and char:FindFirstChildOfClass("Humanoid")
		if root and hum then
			local feet = root.Position - Vector3.new(0, hum.HipHeight + root.Size.Y / 2, 0)
			local r = (feet - Shared.ORIGIN) / B
			if r.X >= -2 and r.Z >= -2 and r.X <= W.sx + 2 and r.Z <= W.sz + 2 and r.Y > -2 and r.Y < W.sy + 4 then
				table.insert(out, {n = p.DisplayName, x = r.X, y = r.Y, z = r.Z, f = Shared.cframeToYaw(root.CFrame)})
			end
		end
	end
	return out
end

BuildRemote.OnServerEvent:Connect(function(player: Player, x: any, y: any, z: any, state: any)
	if not W.ready or type(x) ~= "number" or type(y) ~= "number" or type(z) ~= "number" or type(state) ~= "string" then return end
	x, y, z = math.floor(x), math.floor(y), math.floor(z)
	if not inside(x, y, z) or #state > 80 then return end
	if not W.online then
		MenuRemote:FireClient(player, "toast", "The Minecraft server is offline, so building is paused.")
		return
	end
	local budget = editBudget[player] or 0
	if budget >= 6 then return end
	editBudget[player] = budget + 1
	local cur = getState(x, y, z)
	if state == "minecraft:air" then
		if Shared.look(cur).hidden or string.find(cur, "bedrock") then return end
	else
		if not Shared.look(cur).hidden and not string.find(cur, "grass") and not string.find(cur, "water") then return end
		local name = string.gsub(state, "^minecraft:", "")
		if not table.find(W.placeable or {}, name) then return end
	end
	setState(x, y, z, state)          -- show it straight away; the games server says if it was refused
	rebuildAround(x, y, z)
	table.insert(changes, {x, y, z, state, player.DisplayName})
end)

local function worldLoop()
	local failures = 0
	while true do
		task.wait(failures > 0 and math.min(10, failures * 2) or 0.5)
		for p in pairs(editBudget) do editBudget[p] = 0 end
		if #Players:GetPlayers() == 0 then continue end
		local sending = changes
		changes = {}
		local data, err = post("/api/rbxlink/sync", {server = SERVER_ID, since = W.seq, epoch = W.epoch,
			changes = sending, players = playersInWorld(), world = not W.ready})
		if not data then
			failures += 1
			worldFolder:SetAttribute("Online", false)
			worldFolder:SetAttribute("Status", err)
			continue
		end
		failures = 0
		W.online = data.online == true
		W.placeable = data.placeable
		worldFolder:SetAttribute("Online", W.online)
		worldFolder:SetAttribute("Status", W.online and "" or "The Minecraft server is offline: you can look around, building is paused.")
		if type(data.placeable) == "table" then
			worldFolder:SetAttribute("Placeable", table.concat(data.placeable, ","))
		end
		if data.world ~= nil then
			if type(data.world) == "table" and decodeWorld(data.world) then
				W.epoch = data.epoch
				W.seq = data.seq
				buildAll()
				W.ready = true
				worldFolder:SetAttribute("Ready", true)
			else
				worldFolder:SetAttribute("Status", "The Minecraft server hasn't sent its world yet.")
			end
		elseif W.ready then
			for _, e in ipairs(data.edits or {}) do
				local _, x, y, z, state = e[1], e[2], e[3], e[4], e[5]
				if inside(x, y, z) and getState(x, y, z) ~= state then
					setState(x, y, z, state)
					rebuildAround(x, y, z)
				end
				W.seq = math.max(W.seq, e[1])
			end
			W.seq = math.max(W.seq, tonumber(data.seq) or 0)
		end
		for _, r in ipairs(data.refused or {}) do         -- put back what the games server said no to
			local x, y, z, real = r[1], r[2], r[3], r[4]
			if inside(x, y, z) then
				setState(x, y, z, real)
				rebuildAround(x, y, z)
			end
		end
		updatePeople(data.people)
	end
end

task.spawn(menuLoop)
task.spawn(worldLoop)
