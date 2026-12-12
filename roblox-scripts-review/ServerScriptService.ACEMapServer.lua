-- ACE Map: every ACE Hangout room, built from the Hangout's own map export (hangout/export/ on games.aceclan.lol,
-- made by tools/hangout_map_export.mjs in the games repo). Downloaded when the server starts, so when a Hangout room
-- changes on the website, new Roblox servers get the change by themselves.
--
-- Rooms stand in a row (workspace.ACEMap.<room id>, attribute Origin = where Hangout (0, 0, 0) is). Doors take you to
-- the matching door of the next room, seats have a Sit prompt, arcade cabinets and casino tables open the ACE games
-- menu (ACEMenuClient), signs keep their words. Shared.MAP_SCALE studs per Hangout metre.
-- Setting: ServerStorage.ACEMapURL (default https://games.aceclan.lol/hangout/export/).
-- Pictures: paintings, signs and screens show the Hangout's own pictures (hangout/export/img/<sha1>.png), uploaded to
-- Roblox through Studio and listed in ServerStorage.ACEPictures (file name -> rbxassetid). A picture that isn't listed
-- yet (a room changed on the website) falls back to its average colour and, for signs, its words. Live screens are
-- tagged ACEScreen with their words in attribute Lines; ACEScreensClient draws the live parts on top.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local SS = game:GetService("ServerStorage")
local PPS = game:GetService("ProximityPromptService")
local CS = game:GetService("CollectionService")

local PICS: {[string]: string} = {}
do
	local m = SS:FindFirstChild("ACEPictures")
	local ok, t = pcall(function() return m and require(m) end)
	if ok and type(t) == "table" then PICS = t end
end
local building = {id = "", lines = {} :: {[string]: string}}     -- the room being built: its screens' words by picture

local Shared = require(RS:WaitForChild("ACELink"):WaitForChild("Shared"))
local S = Shared.MAP_SCALE
local ROW_Z = Shared.MAP_ROW_Z
local GAP = 60                                   -- studs between rooms

local setting = SS:FindFirstChild("ACEMapURL")
local BASE = (setting and setting.Value ~= "" and setting.Value) or "https://games.aceclan.lol/hangout/export/"
if string.sub(BASE, -1) ~= "/" then BASE ..= "/" end

local mapFolder = workspace:FindFirstChild("ACEMap") or Instance.new("Folder")
mapFolder.Name = "ACEMap"
mapFolder.Parent = workspace
mapFolder:SetAttribute("Ready", false)

local function get(name: string): any
	for attempt = 1, 3 do
		local ok, res = pcall(HttpService.GetAsync, HttpService, BASE .. name .. "?t=" .. os.time(), true)
		if ok then
			local okd, data = pcall(HttpService.JSONDecode, HttpService, res)
			if okd then return data end
		end
		task.wait(attempt * 2)
	end
	return nil
end

local function v3(t: any): Vector3
	return Vector3.new(t[1] or 0, t[2] or 0, t[3] or 0)
end

-- a Hangout facing (0 = looking towards +z) as a Roblox rotation (Roblox looks along -z)
local function yawCF(f: number): CFrame
	return CFrame.Angles(0, math.pi + (f or 0), 0)
end

local MATERIAL = {metal = Enum.Material.Metal, glass = Enum.Material.Glass, wood = Enum.Material.Wood,
	fabric = Enum.Material.Fabric, stone = Enum.Material.Slate}

local function colour(hex: any): Color3
	local ok, c = pcall(Color3.fromHex, tostring(hex or "#888888"))
	return ok and c or Color3.fromRGB(136, 136, 136)
end

-- The side of a part a room-local direction comes out of
local function sideOf(part: BasePart, face: any): Enum.NormalId
	local n = part.CFrame:VectorToObjectSpace(Vector3.new(face[1] or 0, face[2] or 0, face[3] or 1))
	local ax, ay, az = math.abs(n.X), math.abs(n.Y), math.abs(n.Z)
	if ax >= ay and ax >= az then return n.X > 0 and Enum.NormalId.Right or Enum.NormalId.Left end
	if ay >= az then return n.Y > 0 and Enum.NormalId.Top or Enum.NormalId.Bottom end
	return n.Z > 0 and Enum.NormalId.Back or Enum.NormalId.Front
end

-- A painting, sign or screen: the Hangout's own picture on the side it faces
local function picture(p: BasePart, sh: any)
	if sh.kind == "tile" then
		-- a repeating pattern (carpet, wallpaper): a Texture, tiled at the Hangout's own tile size
		local face = sideOf(p, sh.face or {0, 1, 0})
		local t = Instance.new("Texture")
		t.Name = "Tile"
		t.Texture = PICS[sh.img]
		t.Face = face
		local u, v
		if face == Enum.NormalId.Top or face == Enum.NormalId.Bottom then u, v = p.Size.X, p.Size.Z
		elseif face == Enum.NormalId.Front or face == Enum.NormalId.Back then u, v = p.Size.X, p.Size.Y
		else u, v = p.Size.Z, p.Size.Y end
		local ts, n = sh.tileSize, sh.tile
		local a = ts and ts[1] and ts[1] * S or (n and n[1] and math.max(u, v) / n[1]) or 4
		local b = ts and ts[2] and ts[2] * S or (n and n[2] and math.min(u, v) / n[2]) or a
		if u >= v then t.StudsPerTileU, t.StudsPerTileV = a, b else t.StudsPerTileU, t.StudsPerTileV = b, a end
		t.Parent = p
		return
	end
	local g = Instance.new("SurfaceGui")
	g.Name = "Picture"
	g.Face = sideOf(p, sh.face or {0, 0, 1})
	g.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	g.PixelsPerStud = 24
	g.LightInfluence = sh.kind == "picture" and 0.9 or 0
	g.Brightness = sh.kind == "screen" and 1.3 or 1
	g.MaxDistance = 180
	local img = Instance.new("ImageLabel")
	img.Name = "Image"
	img.Size = UDim2.fromScale(1, 1)
	img.BackgroundTransparency = 1
	img.Image = PICS[sh.img]
	img.ScaleType = Enum.ScaleType.Stretch
	img.Parent = g
	g.Parent = p
	p.Name = sh.kind == "screen" and "Screen" or sh.kind == "sign" and "Sign" or "Picture"
	if sh.kind == "screen" then
		p:SetAttribute("Room", building.id)
		p:SetAttribute("Lines", building.lines[sh.img] or "")
		CS:AddTag(p, "ACEScreen")
	end
end

-- One exported shape -> one part (origin: the room's CFrame)
local function shape(sh: any, origin: CFrame, parent: Instance, signs: {[string]: boolean}): BasePart?
	local s = sh.s
	if type(s) ~= "table" then return nil end
	-- a sky dome (Town of ACE Square's is 380 m across): Roblox has its own sky, and a part that size would trap people
	if math.max(s[1], s[2], s[3]) > 150 then return nil end
	-- merged decorations exported as one big box (a slab across the room): left out
	if sh.k == "mesh" then
		local d = {s[1], s[2], s[3]}
		table.sort(d)
		if d[2] > 3 then return nil end
	end
	local q = sh.q or {0, 0, 0, 1}
	local cf = origin * CFrame.new(sh.p[1] * S, sh.p[2] * S, sh.p[3] * S, q[1], q[2], q[3], q[4])
	local size = Vector3.new(math.max(s[1] * S, 0.05), math.max(s[2] * S, 0.05), math.max(s[3] * S, 0.05))
	local p = Instance.new("Part")
	if sh.k == "cyl" then
		-- rt = top width / bottom width. A cone or a cup is drawn as a few stacked bands; an oval (x and z differ) as a
		-- stretched cylinder mesh
		local rt = sh.rt or 1
		local oval = math.max(size.X, size.Z) > math.min(size.X, size.Z) * 1.15
		local bands = (math.abs(1 - rt) > 0.15 and size.Y > 0.5) and (size.Y > 3 and 4 or 3) or 1
		local function widthAt(t: number): number      -- 0 = bottom, 1 = top, as a share of the widest
			if rt <= 1 then return 1 + (rt - 1) * t end
			return 1 / rt + (1 - 1 / rt) * t
		end
		if bands > 1 then
			local h = size.Y / bands
			for i = 1, bands - 1 do
				local f = widthAt((i - 0.5) / bands)
				local b = Instance.new("Part")
				b.Anchored, b.CanTouch, b.CastShadow = true, false, size.Y > 1
				b.TopSurface, b.BottomSurface = Enum.SurfaceType.Smooth, Enum.SurfaceType.Smooth
				b.Color = colour(sh.tc or sh.c)
				b.Material = MATERIAL[sh.mt or ""] or Enum.Material.SmoothPlastic
				b.Transparency = sh.o and math.clamp(1 - sh.o, 0, 1) or 0
				b.CanCollide = false
				b.CanQuery = false
				local bcf = cf * CFrame.new(0, -size.Y / 2 + (i - 0.5) * h, 0)
				if oval then
					local m = Instance.new("SpecialMesh")
					m.MeshType = Enum.MeshType.Cylinder
					m.Parent = b
					b.Size = Vector3.new(math.max(size.X * f, 0.05), h, math.max(size.Z * f, 0.05))
					b.CFrame = bcf
				else
					b.Shape = Enum.PartType.Cylinder
					local d = math.max(size.X, size.Z) * f
					b.Size = Vector3.new(h, math.max(d, 0.05), math.max(d, 0.05))
					b.CFrame = bcf * CFrame.Angles(0, 0, math.pi / 2)
				end
				b.Name = "Band"
				b.Parent = parent
			end
			-- the part itself is the top band
			local f = widthAt((bands - 0.5) / bands)
			cf = cf * CFrame.new(0, size.Y / 2 - h / 2, 0)
			size = Vector3.new(size.X * f, h, size.Z * f)
		elseif rt ~= 1 then
			local f = widthAt(0.5)                      -- a small cone: its middle width
			size = Vector3.new(size.X * f, size.Y, size.Z * f)
		end
		if oval then
			local m = Instance.new("SpecialMesh")
			m.MeshType = Enum.MeshType.Cylinder
			m.Parent = p
		else
			p.Shape = Enum.PartType.Cylinder
			local d = math.max(size.X, size.Z)
			size = Vector3.new(size.Y, d, d)
			cf = cf * CFrame.Angles(0, 0, math.pi / 2)
		end
	elseif (sh.k == "mesh" and math.min(s[1], s[2], s[3]) > 0.25 and math.max(s[1], s[2], s[3]) < 3 * math.min(s[1], s[2], s[3]))
		or sh.k == "ball" then
		-- round: a ball, or a squashed one (hills, plants, cushions) drawn as an ellipsoid of its exact size
		local lo, hi = math.min(size.X, size.Y, size.Z), math.max(size.X, size.Y, size.Z)
		if hi <= lo * 1.2 then
			p.Shape = Enum.PartType.Ball
			local d = (size.X + size.Y + size.Z) / 3
			size = Vector3.new(d, d, d)
		else
			local m = Instance.new("SpecialMesh")
			m.MeshType = Enum.MeshType.Sphere
			m.Parent = p
			p:SetAttribute("Ellipsoid", true)
		end
	end
	p.Size = size
	p.CFrame = cf
	p.Anchored = true
	p.TopSurface, p.BottomSurface = Enum.SurfaceType.Smooth, Enum.SurfaceType.Smooth
	local c = colour(sh.tc or sh.c)
	local biggest = math.max(s[1], s[2], s[3])
	if sh.tex and not sh.tc and not sh.e then
		-- a picture we can't bring over: keep its frame colour, but darken plain white canvases (screens, paintings)
		local _, sat, val = c:ToHSV()
		if sat < 0.08 and val > 0.85 then c = Color3.fromRGB(42, 34, 48) end
	end
	p.Color = c
	if sh.e and not sh.tex then
		p.Material = biggest < 0.6 and Enum.Material.Neon or Enum.Material.SmoothPlastic
	else
		p.Material = MATERIAL[sh.mt or ""] or Enum.Material.SmoothPlastic
	end
	p.Transparency = sh.o and math.clamp(1 - sh.o, 0, 1) or 0
	if sh.o and sh.o < 0.05 then return nil end
	local smallest = math.min(s[1], s[2], s[3])
	p.CanCollide = biggest >= 0.45 and (p.Transparency < 0.9) and not p:GetAttribute("Ellipsoid")
	p.CanTouch = false
	p.CanQuery = biggest >= 0.3
	p.CastShadow = biggest >= 0.5 and p.Transparency < 0.5
	p.Name = sh.k == "mesh" and "Model" or "Piece"
	if sh.img and PICS[sh.img] then
		picture(p, sh)
		if sh.cut then
			-- a picture with see-through parts (a felt cut to its table, a wheel face): no box around it
			p.Transparency = 1
			p.CanCollide = false
			p.CastShadow = false
		end
	end
	if type(sh.live) == "table" and (sh.live.casino or sh.live.hallway) then
		-- a screen that shows live numbers (ACEScreensClient draws them): casino boards, hallway door plates
		p:SetAttribute("LiveKind", sh.live.hallway and "door" or tostring(sh.live.casino))
		p:SetAttribute("LiveRoom", sh.live.room and tostring(sh.live.room) or nil)
		p:SetAttribute("LiveTable", sh.live.table and tostring(sh.live.table) or nil)
		p:SetAttribute("LiveLabel", sh.live.label and tostring(sh.live.label) or nil)
		p:SetAttribute("Room", building.id)
		if not p:FindFirstChild("Picture") then
			-- no uploaded picture yet: still give the client a side to draw on
			local g = Instance.new("SurfaceGui")
			g.Name = "Picture"
			g.Face = sideOf(p, sh.face or {0, 0, 1})
			g.Enabled = false
			g.Parent = p
		end
		CS:AddTag(p, "ACEScreen")
	end
	p.Parent = parent
	return p
end

-- Words on a sign: a see-through part just in front of the picture with a SurfaceGui
local function sign(t: any, origin: CFrame, parent: Instance)
	local q = t.q or {0, 0, 0, 1}
	local w, h = (t.w or 1) * S, (t.h or 1) * S
	if w < 0.4 or h < 0.2 then return end
	local cf = origin * CFrame.new(t.p[1] * S, t.p[2] * S, t.p[3] * S, q[1], q[2], q[3], q[4]) * CFrame.new(0, 0, 0.06)
	local p = Instance.new("Part")
	p.Name = "Words"
	p.Size = Vector3.new(w, h, 0.05)
	p.CFrame = cf
	p.Anchored, p.CanCollide, p.CanTouch, p.CanQuery, p.CastShadow = true, false, false, false, false
	p.Transparency = 1
	p.Parent = parent
	local g = Instance.new("SurfaceGui")
	g.Face = Enum.NormalId.Back                          -- the Hangout's picture faces local +z
	g.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	g.PixelsPerStud = 40
	g.LightInfluence = 0.4
	g.MaxDistance = 140
	g.Parent = p
	local lines = type(t.text) == "table" and t.text or {tostring(t.text)}
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Size = UDim2.fromScale(1, 1)
	label.TextScaled = true
	label.TextWrapped = true
	label.Font = Enum.Font.GothamBold
	label.RichText = false
	local ok, tc = pcall(Color3.fromHex, tostring(t.c or "#ffffff"))
	if not ok then
		local r, gg, b = string.match(tostring(t.c), "(%d+)%D+(%d+)%D+(%d+)")
		tc = r and Color3.fromRGB(tonumber(r), tonumber(gg), tonumber(b)) or Color3.new(1, 1, 1)
	end
	label.TextColor3 = tc
	label.Text = table.concat(lines, "\n")
	label.Parent = g
	local pad = Instance.new("UIPadding")
	pad.PaddingLeft, pad.PaddingRight = UDim.new(0.06, 0), UDim.new(0.06, 0)
	pad.PaddingTop, pad.PaddingBottom = UDim.new(0.08, 0), UDim.new(0.08, 0)
	pad.Parent = label
end

local function light(l: any, origin: CFrame, parent: Instance)
	local p = Instance.new("Part")
	p.Name = "Light"
	p.Size = Vector3.new(0.2, 0.2, 0.2)
	p.Transparency = 1
	p.Anchored, p.CanCollide, p.CanTouch, p.CanQuery, p.CastShadow = true, false, false, false, false
	local pos = origin * (v3(l.p) * S)
	local lt: Light
	if l.spot then
		p.CFrame = CFrame.lookAt(pos, origin * (v3(l.spot) * S))
		local sl = Instance.new("SpotLight")
		sl.Face = Enum.NormalId.Front
		sl.Angle = math.clamp(math.deg(l.a or 0.6) * 2, 20, 120)
		lt = sl
	else
		p.CFrame = CFrame.new(pos)
		lt = Instance.new("PointLight")
	end
	lt.Color = colour(l.c)
	lt.Range = math.clamp((l.d or 12) * S * 0.8, 16, 60)
	lt.Brightness = math.clamp((l.i or 8) / 10, 0.4, 2.2)
	lt.Shadows = false
	lt.Parent = p
	p.Parent = parent
end

-- ---- Building ---------------------------------------------------------------------------------------------------
local MENU_GAMES = {}
for _, g in ipairs({"poker", "trivia", "bigboard", "summit", "crown", "bingo", "holdem", "blackjack", "roulette", "wheel",
	"baccarat", "craps", "slots", "videopoker"}) do MENU_GAMES[g] = true end

local rooms: {[string]: any} = {}           -- id -> {data, origin: CFrame, model}
local doorPads: {[BasePart]: any} = {}

local function build(data: any, origin: CFrame)
	building.id, building.lines = data.id, {}
	for _, t in ipairs(data.texts or {}) do
		if t.img and type(t.text) == "table" then building.lines[t.img] = table.concat(t.text, "\n") end
	end
	local model = Instance.new("Model")
	model.Name = data.id
	model:SetAttribute("Origin", origin.Position)
	model:SetAttribute("Name", data.name)
	local pieces = Instance.new("Folder")
	pieces.Name = "Pieces"
	local made = 0
	local chunk = Instance.new("Folder")
	chunk.Name = "Chunk"
	for _, sh in ipairs(data.shapes or {}) do
		if shape(sh, origin, chunk, {}) then made += 1 end
		if made % 250 == 0 then
			chunk.Parent = pieces
			chunk = Instance.new("Folder")
			chunk.Name = "Chunk"
			task.wait()
		end
	end
	chunk.Parent = pieces
	pieces.Parent = model
	local extra = Instance.new("Folder")
	extra.Name = "Fittings"
	for _, t in ipairs(data.texts or {}) do
		if not (t.img and PICS[t.img]) and not (type(t.live) == "table" and (t.live.casino or t.live.hallway)) then sign(t, origin, extra) end     -- the picture already has its words
	end
	for _, l in ipairs(data.lights or {}) do light(l, origin, extra) end
	-- seats: sit with a prompt (no sitting down by walking into a sofa)
	for i, st in ipairs(data.seats or {}) do
		local pos = origin * Vector3.new(st.p[1] * S, (st.p[2] or 0.47) * S, st.p[3] * S)
		local seat = Instance.new("Seat")
		seat.Name = "Seat" .. i
		seat.Size = Vector3.new(2, 0.3, 2)
		seat.CFrame = CFrame.new(pos - Vector3.new(0, 0.15, 0)) * yawCF(st.yaw)
		seat.Transparency = 1
		seat.Anchored, seat.CanCollide, seat.CanTouch, seat.CastShadow = true, false, false, false
		local prompt = Instance.new("ProximityPrompt")
		prompt.ActionText = "Sit"
		prompt.ObjectText = ""
		prompt.KeyboardKeyCode = Enum.KeyCode.F
		prompt.MaxActivationDistance = 6
		prompt.RequiresLineOfSight = false
		prompt.Style = Enum.ProximityPromptStyle.Default
		prompt:SetAttribute("ACESeat", true)
		prompt.Parent = seat
		seat.Parent = extra
	end
	-- cabinets and tables: open the ACE games menu
	local seatSpots = {}
	for _, st in ipairs(data.seats or {}) do table.insert(seatSpots, st.p) end
	for _, u in ipairs(data.uses or {}) do
		-- "Sit at the snack bar", "Sit in the armchair": a seat there if the export has none
		local label = tostring(u.label or "")
		if string.sub(label, 1, 4) == "Sit " and not u.game and not u.table and not u.felt then
			local near = false
			for _, sp in ipairs(seatSpots) do
				if math.abs(sp[1] - u.p[1]) < 0.5 and math.abs(sp[3] - u.p[3]) < 0.5 then near = true end
			end
			if not near then
				table.insert(seatSpots, u.p)
				local seat = Instance.new("Seat")
				seat.Name = "Seat"
				seat.Size = Vector3.new(2, 0.3, 2)
				seat.CFrame = CFrame.new(origin * Vector3.new(u.p[1] * S, 0.47 * S - 0.15, u.p[3] * S)) * yawCF(u.yaw)
				seat.Transparency = 1
				seat.Anchored, seat.CanCollide, seat.CanTouch, seat.CastShadow = true, false, false, false
				local prompt = Instance.new("ProximityPrompt")
				prompt.ActionText = "Sit"
				prompt.ObjectText = ""
				prompt.KeyboardKeyCode = Enum.KeyCode.F
				prompt.MaxActivationDistance = 6
				prompt.RequiresLineOfSight = false
				prompt:SetAttribute("ACESeat", true)
				prompt.Parent = seat
				seat.Parent = extra
			end
		end
		local where = (u.felt and ("felt:" .. u.felt)) or u.table or (u.game and ("game:" .. u.game)) or nil
		if where then
			local p = Instance.new("Part")
			p.Name = "Use"
			p.Size = Vector3.new(1, 1, 1)
			p.Transparency = 1
			p.Anchored, p.CanCollide, p.CanTouch, p.CanQuery, p.CastShadow = true, false, false, false, false
			p.CFrame = CFrame.new(origin * Vector3.new(u.p[1] * S, 3.5, u.p[3] * S))
			local prompt = Instance.new("ProximityPrompt")
			prompt.ActionText = string.gsub(tostring(u.label or "Play"), "^Play ", "")
			prompt.ObjectText = "ACE Games"
			prompt.ActionText = "Play"
			prompt.ObjectText = string.gsub(tostring(u.label or ""), "^Play %a*%s*", "")
			if prompt.ObjectText == "" then prompt.ObjectText = tostring(u.label or "") end
			if u.game and not MENU_GAMES[u.game] then
				prompt.ActionText = "Coming soon"
				prompt.ObjectText = prompt.ObjectText .. " (not in Roblox yet)"
			end
			prompt.MaxActivationDistance = math.max(6, (u.r or 1.6) * S + 2)
			prompt.RequiresLineOfSight = false
			prompt.HoldDuration = 0
			prompt:SetAttribute("ACEMenu", where)
			prompt:SetAttribute("Label", u.label)
			prompt.Parent = p
			p:SetAttribute("Room", u.table)
			p:SetAttribute("Game", u.game)
			p:SetAttribute("Felt", u.felt)
			p.Parent = extra
		end
	end
	-- doors: walk onto the mat
	for _, d in ipairs(data.doors or {}) do
		if d.open ~= false then
			local pad = Instance.new("Part")
			pad.Name = "Door_" .. tostring(d.to)
			pad.Size = Vector3.new(1.4 * S, 6, 0.5 * S)
			pad.CFrame = CFrame.new(origin * Vector3.new(d.p[1] * S, 3, d.p[3] * S)) * yawCF(d.yaw)
			pad.Transparency = 1
			pad.Anchored, pad.CanCollide, pad.CanQuery, pad.CastShadow = true, false, false, false
			pad.CanTouch = true
			pad:SetAttribute("To", d.to)
			pad:SetAttribute("Label", d.label)
			pad.Parent = extra
			doorPads[pad] = {from = data.id, door = d}
		end
	end
	extra.Parent = model
	model.Parent = mapFolder
	rooms[data.id] = {data = data, origin = origin, model = model}
	return model
end

-- Where you come out when you go from room `from` to room `to`: in front of `to`'s door back to `from`
local function arrival(from: string, to: string): CFrame?
	if to == "mcworld" then
		local world = workspace:FindFirstChild("ACEBuildWorld")
		local size = world and world:GetAttribute("Size")
		local x = size and size.X * Shared.BLOCK / 2 or 12
		return CFrame.new(Shared.ORIGIN + Vector3.new(x, 4, -10))
	end
	local r = rooms[to]
	if not r then return nil end
	for _, d in ipairs(r.data.doors or {}) do
		if d.to == from and d.arrive then
			local pos = r.origin * Vector3.new(d.arrive.p[1] * S, 3, d.arrive.p[3] * S)
			return CFrame.new(pos) * yawCF(d.arrive.yaw)
		end
	end
	local sp = r.data.spawn or {p = {0, 0, 0}, yaw = 0}
	return CFrame.new(r.origin * Vector3.new(sp.p[1] * S, 3, sp.p[3] * S)) * yawCF(sp.yaw)
end

local lastDoor: {[Player]: number} = {}

local function travel(player: Player, cf: CFrame, to: string)
	local char = player.Character
	local hum = char and char:FindFirstChildOfClass("Humanoid")
	if not char or not hum or hum.Health <= 0 then return end
	lastDoor[player] = os.clock()
	if hum.SeatPart then hum.Sit = false end
	char:PivotTo(cf + Vector3.new(0, hum.HipHeight + 1.5, 0))
	player:SetAttribute("Area", to)
end

local function onTouched(pad: BasePart, hit: BasePart)
	local info = doorPads[pad]
	local char = hit.Parent
	local player = char and Players:GetPlayerFromCharacter(char)
	if not info or not player or os.clock() - (lastDoor[player] or 0) < 1.5 then return end
	local cf = arrival(info.from, info.door.to)
	if cf then travel(player, cf, info.door.to) end
end

PPS.PromptTriggered:Connect(function(prompt: ProximityPrompt, player: Player)
	local char = player.Character
	local hum = char and char:FindFirstChildOfClass("Humanoid")
	if not hum then return end
	if prompt:GetAttribute("ACESeat") then
		local seat = prompt.Parent
		if seat and seat:IsA("Seat") and not seat.Occupant then seat:Sit(hum) end
	elseif prompt:GetAttribute("ACEMenu") then
		-- sit down at the nearest free seat by the table or cabinet, if there is one close by
		local at = (prompt.Parent :: BasePart).Position
		local best, bestD = nil, 3.2 * S
		local room = prompt.Parent and prompt.Parent.Parent
		for _, s in ipairs(room and room:GetChildren() or {}) do
			if s:IsA("Seat") and not s.Occupant then
				local d = (Vector2.new(s.Position.X, s.Position.Z) - Vector2.new(at.X, at.Z)).Magnitude
				if d < bestD then best, bestD = s, d end
			end
		end
		if best and not hum.SeatPart then best:Sit(hum) end
	end
end)

Players.PlayerRemoving:Connect(function(p) lastDoor[p] = nil end)

-- Hand out the doors' Touched after building, and move the spawn into the Lounge
local function start()
	local index = get("index.json")
	if type(index) ~= "table" or type(index.rooms) ~= "table" then
		warn("ACE Map: couldn't load the Hangout map from " .. BASE)
		mapFolder:SetAttribute("Status", "Couldn't load the Hangout map")
		return
	end
	local x = 0
	for _, entry in ipairs(index.rooms) do
		local data = get(entry.id .. ".json")
		if type(data) == "table" and type(data.shapes) == "table" then
			local b = data.bounds or {min = {-15, 0, -15}, max = {15, 6, 15}}
			local minX, maxX = (b.min[1] or -15) * S, (b.max[1] or 15) * S
			local origin = CFrame.new(x - minX, 0.02, ROW_Z)
			local ok, err = pcall(build, data, origin)
			if not ok then warn("ACE Map: " .. entry.id .. ": " .. tostring(err)) end
			x += (maxX - minX) + GAP
			mapFolder:SetAttribute("Built", (mapFolder:GetAttribute("Built") or 0) + 1)
		end
	end
	-- a way back from the shared build world: a glowing pad next to where you arrive
	local back = Instance.new("Part")
	back.Name = "BackToHangout"
	local world = workspace:FindFirstChild("ACEBuildWorld")
	local size = world and world:GetAttribute("Size")
	local bx = size and size.X * Shared.BLOCK / 2 or 12
	back.Size = Vector3.new(8, 0.4, 8)
	back.CFrame = CFrame.new(Shared.ORIGIN + Vector3.new(bx + 10, 0.2, -16))
	back.Anchored, back.CanCollide = true, false
	back.Material = Enum.Material.Neon
	back.Color = Color3.fromRGB(167, 139, 250)
	back.Transparency = 0.3
	back.Parent = mapFolder
	local bb = Instance.new("BillboardGui")
	bb.Size = UDim2.fromOffset(220, 40)
	bb.StudsOffset = Vector3.new(0, 4, 0)
	bb.MaxDistance = 120
	bb.Parent = back
	local bt = Instance.new("TextLabel")
	bt.Size = UDim2.fromScale(1, 1)
	bt.BackgroundTransparency = 1
	bt.Font = Enum.Font.GothamBold
	bt.TextScaled = true
	bt.TextColor3 = Color3.new(1, 1, 1)
	bt.TextStrokeTransparency = 0.4
	bt.Text = "Back to the Hangout"
	bt.Parent = bb
	doorPads[back] = {from = "mcworld", door = {to = "hallway"}}
	for pad in pairs(doorPads) do
		pad.Touched:Connect(function(hit) onTouched(pad, hit) end)
	end
	-- arrive in the Lounge
	local start = rooms[index.start or "lounge"]
	if start then
		local sp = start.data.spawn or {p = {0, 0, 0}, yaw = 0}
		local spawn = workspace:FindFirstChildOfClass("SpawnLocation")
		if spawn then
			spawn.CFrame = CFrame.new(start.origin * Vector3.new(sp.p[1] * S, 0.2, sp.p[3] * S)) * yawCF(sp.yaw)
		end
		for _, p in ipairs(Players:GetPlayers()) do
			if not lastDoor[p] then
				local cf = CFrame.new(start.origin * Vector3.new(sp.p[1] * S, 3, sp.p[3] * S)) * yawCF(sp.yaw)
				travel(p, cf, start.data.id)
			end
		end
	end
	mapFolder:SetAttribute("Ready", true)
end

Players.PlayerAdded:Connect(function(p)
	p:SetAttribute("Area", "lounge")
end)

-- Teleport between rooms from the quick travel menu (ACEMenuClient: M)
local Travel = RS.ACELink:FindFirstChild("TravelRemote") or Instance.new("RemoteEvent")
Travel.Name = "TravelRemote"
Travel.Parent = RS.ACELink
Travel.OnServerEvent:Connect(function(player, to)
	if type(to) ~= "string" or os.clock() - (lastDoor[player] or 0) < 1 then return end
	local r = rooms[to]
	if r then
		local sp = r.data.spawn or {p = {0, 0, 0}, yaw = 0}
		travel(player, CFrame.new(r.origin * Vector3.new(sp.p[1] * S, 3, sp.p[3] * S)) * yawCF(sp.yaw), to)
	elseif to == "mcworld" then
		local cf = arrival("", "mcworld")
		if cf then travel(player, cf, to) end
	end
end)

task.spawn(start)
