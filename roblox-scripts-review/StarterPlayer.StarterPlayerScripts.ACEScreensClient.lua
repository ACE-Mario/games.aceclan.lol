-- ACE Screens: the live parts of the Hangout's screens (ACEMapServer tags them ACEScreen, with their words in Lines).
--   Lounge "In the Hangout"   everyone in every world (web, Minecraft, Roblox) and the room they're in
--   Lounge clock              your own time and date
--   Hallway door screens      how many people are in that room right now
--   Card Room table screens   the live game at that felt: status and who's sitting
--   Arcade cabinet screens    a LIVE strip when that game is being played
--   Arcade LIVE NOW board     every game being played right now
--   Casino (attribute LiveKind from the export's "live"): table signs (N playing / Open), slots jackpot, High
--                             Rollers + Big Wins, and YOUR WALLET (your own balance, from your Player's attributes)
-- Everything else keeps the picture from the website. Data: ACELink attribute Live (ACEWorldsServer, already
-- filtered) and the Area attribute on Roblox players.

local Players = game:GetService("Players")
local CS = game:GetService("CollectionService")
local RS = game:GetService("ReplicatedStorage")
local HttpService = game:GetService("HttpService")

local player = Players.LocalPlayer
local Link = RS:WaitForChild("ACELink")
local playerGui = player:WaitForChild("PlayerGui")

local PANEL = Color3.fromRGB(26, 20, 17)
local GOLD = Color3.fromRGB(232, 176, 74)
local TEXT = Color3.fromRGB(240, 236, 228)
local DIM = Color3.fromRGB(170, 160, 148)
local GREEN = Color3.fromRGB(110, 210, 120)
local SRC_COLOUR = {web = Color3.fromRGB(167, 139, 250), mc = Color3.fromRGB(110, 190, 80), rbx = Color3.fromRGB(240, 90, 90)}
local SRC_NAME = {web = "Hangout", mc = "Minecraft", rbx = "Roblox"}

local function live(): any
	local raw = Link:GetAttribute("Live")
	local ok, t = pcall(HttpService.JSONDecode, HttpService, typeof(raw) == "string" and raw or "{}")
	if not ok or type(t) ~= "table" then t = {} end
	t.people = t.people or {}
	t.tables = t.tables or {}
	return t
end

local function money(n: number): string
	local s = tostring(math.floor(math.abs(n or 0)))
	local out = string.reverse((string.gsub(string.reverse(s), "(%d%d%d)", "%1,")))
	if string.sub(out, 1, 1) == "," then out = string.sub(out, 2) end
	return (n < 0 and "-$" or "$") .. out
end

local function playing(x: any): boolean
	return #x.seats > 0 or x.inGame
end

local function roomName(id: string): string
	local map = workspace:FindFirstChild("ACEMap")
	local m = map and map:FindFirstChild(id)
	if id == "mcworld" then return "Minecraft World" end
	return m and m:GetAttribute("Name") or id
end

-- everyone, everywhere: {n, src, a}
local function everyone(L: any): {any}
	local out = {}
	for _, p in ipairs(Players:GetPlayers()) do
		table.insert(out, {n = p.DisplayName, src = "rbx", a = tostring(p:GetAttribute("Area") or "lounge")})
	end
	for _, q in ipairs(L.people) do table.insert(out, q) end
	return out
end

local function label(parent: Instance, name: string, pos: UDim2, size: UDim2, font: Enum.Font, colour: Color3, align: Enum.TextXAlignment?): TextLabel
	local t = Instance.new("TextLabel")
	t.Name = name
	t.BackgroundTransparency = 1
	t.Position, t.Size = pos, size
	t.Font = font
	t.TextScaled = true
	t.TextColor3 = colour
	t.TextXAlignment = align or Enum.TextXAlignment.Left
	t.Text = ""
	t.Parent = parent
	return t
end

-- A screen's live layer: a SurfaceGui on the same side as its picture. full = covers it, otherwise a strip at the bottom
local function layer(part: BasePart, full: boolean): (SurfaceGui, Frame)
	local pic = part:FindFirstChild("Picture") :: SurfaceGui?
	local g = Instance.new("SurfaceGui")
	g.Name = "ACEScreen_" .. part:GetFullName()
	g.Adornee = part
	g.Face = pic and pic.Face or Enum.NormalId.Back
	g.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
	g.PixelsPerStud = 40
	g.LightInfluence = 0
	g.Brightness = 1.3
	g.MaxDistance = 120
	g.ZOffset = 1
	g.ResetOnSpawn = false
	local f = Instance.new("Frame")
	f.BackgroundColor3 = PANEL
	f.BorderSizePixel = 0
	if full then
		f.Size = UDim2.fromScale(1, 1)
	else
		f.AnchorPoint = Vector2.new(0, 1)
		f.Position = UDim2.fromScale(0, 1)
		f.Size = UDim2.fromScale(1, 0.3)
		f.BackgroundTransparency = 0.08
	end
	f.Parent = g
	local pad = Instance.new("UIPadding")
	pad.PaddingLeft, pad.PaddingRight = UDim.new(0.05, 0), UDim.new(0.05, 0)
	pad.PaddingTop, pad.PaddingBottom = UDim.new(full and 0.06 or 0.1, 0), UDim.new(full and 0.06 or 0.1, 0)
	pad.Parent = f
	g.Parent = playerGui
	return g, f
end

type Screen = {part: BasePart, update: (any) -> ()}
local screens: {[BasePart]: Screen} = {}

local function nearestUse(part: BasePart, attr: string): string?
	local room = part:FindFirstAncestorOfClass("Model")
	local fit = room and room:FindFirstChild("Fittings")
	local best, bestD = nil, 14
	for _, u in ipairs(fit and fit:GetChildren() or {}) do
		if u.Name == "Use" and u:IsA("BasePart") and u:GetAttribute(attr) then
			local d = (Vector2.new(u.Position.X, u.Position.Z) - Vector2.new(part.Position.X, part.Position.Z)).Magnitude
			if d < bestD then best, bestD = u:GetAttribute(attr), d end
		end
	end
	return best
end

local function setup(part: BasePart)
	if screens[part] or not part:IsA("BasePart") then return end
	local lines = string.split(tostring(part:GetAttribute("Lines") or ""), "\n")
	local first = string.upper(lines[1] or "")
	local room = tostring(part:GetAttribute("Room") or "")
	local update: ((any) -> ())? = nil

	local kind = part:GetAttribute("LiveKind")
	if kind == "sign" then
		local id, name = part:GetAttribute("LiveTable"), tostring(part:GetAttribute("LiveLabel") or "")
		local _, f = layer(part, true)
		label(f, "Title", UDim2.fromScale(0, 0.02), UDim2.fromScale(1, 0.5), Enum.Font.GothamBlack, GOLD, Enum.TextXAlignment.Center).Text = name
		local st = label(f, "Status", UDim2.fromScale(0, 0.58), UDim2.fromScale(1, 0.36), Enum.Font.GothamBold, TEXT, Enum.TextXAlignment.Center)
		update = function(L)
			local n = 0
			for _, x in ipairs(L.tables) do if x.area == "casino" and x.table == id then n = #x.seats end end
			st.Text = n > 0 and ("● " .. n .. " playing") or "Open"
			st.TextColor3 = n > 0 and GREEN or DIM
		end

	elseif kind == "jackpot" then
		local _, f = layer(part, true)
		label(f, "Title", UDim2.fromScale(0, 0), UDim2.fromScale(1, 0.34), Enum.Font.GothamBlack, GOLD, Enum.TextXAlignment.Center).Text = "SLOTS JACKPOT"
		local amt = label(f, "Amount", UDim2.fromScale(0, 0.38), UDim2.fromScale(1, 0.6), Enum.Font.GothamBlack, TEXT, Enum.TextXAlignment.Center)
		update = function(L)
			amt.Text = money(L.casino and L.casino.jackpot or 2500)
		end

	elseif kind == "rollers" then
		local _, f = layer(part, true)
		label(f, "T1", UDim2.fromScale(0, 0), UDim2.fromScale(0.48, 0.13), Enum.Font.GothamBlack, GOLD).Text = "HIGH ROLLERS"
		label(f, "T2", UDim2.fromScale(0.52, 0), UDim2.fromScale(0.48, 0.13), Enum.Font.GothamBlack, GOLD).Text = "BIG WINS"
		local left, right = {}, {}
		for i = 1, 6 do
			local y = 0.17 + (i - 1) * 0.135
			left[i] = {label(f, "LN" .. i, UDim2.fromScale(0, y), UDim2.fromScale(0.3, 0.1), Enum.Font.GothamBold, TEXT),
				label(f, "LB" .. i, UDim2.fromScale(0.3, y), UDim2.fromScale(0.18, 0.1), Enum.Font.GothamMedium, GREEN, Enum.TextXAlignment.Right)}
			right[i] = {label(f, "RN" .. i, UDim2.fromScale(0.52, y), UDim2.fromScale(0.3, 0.1), Enum.Font.GothamBold, TEXT),
				label(f, "RB" .. i, UDim2.fromScale(0.82, y), UDim2.fromScale(0.18, 0.1), Enum.Font.GothamMedium, GREEN, Enum.TextXAlignment.Right)}
		end
		update = function(L)
			local c = L.casino or {}
			for i = 1, 6 do
				local l, w = (c.leaders or {})[i], (c.feed or {})[i]
				left[i][1].Text, left[i][2].Text = l and l.name or (i == 1 and "No one yet" or ""), l and money(l.balance) or ""
				right[i][1].Text = w and (w.name .. (w.game ~= "" and (" · " .. w.game) or "")) or (i == 1 and "No big wins yet" or "")
				right[i][2].Text = w and ("+" .. money(w.amount)) or ""
			end
		end

	elseif kind == "wallet" then
		local _, f = layer(part, true)
		label(f, "Title", UDim2.fromScale(0, 0), UDim2.fromScale(1, 0.2), Enum.Font.GothamBlack, GOLD, Enum.TextXAlignment.Center).Text = "YOUR WALLET"
		local bal = label(f, "Balance", UDim2.fromScale(0, 0.24), UDim2.fromScale(1, 0.42), Enum.Font.GothamBlack, TEXT, Enum.TextXAlignment.Center)
		local nxt = label(f, "Next", UDim2.fromScale(0, 0.72), UDim2.fromScale(1, 0.18), Enum.Font.GothamMedium, DIM, Enum.TextXAlignment.Center)
		update = function()
			local b = player:GetAttribute("CasinoBalance")
			local hourly = player:GetAttribute("CasinoHourly") or 100
			if b == nil then
				bal.Text = "Play money"
				nxt.Text = "+" .. money(hourly) .. " every hour you're here"
			else
				bal.Text = money(b)
				local secs = math.max(0, math.floor(player:GetAttribute("CasinoNextPay") or 0))
				nxt.Text = "+" .. money(hourly) .. " in " .. string.format("%d:%02d", secs // 60, secs % 60)
			end
		end

	elseif first == "LIVE NOW" then
		local _, f = layer(part, true)
		label(f, "Title", UDim2.fromScale(0, 0), UDim2.fromScale(1, 0.16), Enum.Font.GothamBlack, GOLD).Text = "LIVE NOW"
		local rows = {}
		for i = 1, 6 do
			local y = 0.2 + (i - 1) * 0.13
			rows[i] = {label(f, "G" .. i, UDim2.fromScale(0, y), UDim2.fromScale(0.6, 0.1), Enum.Font.GothamBold, TEXT),
				label(f, "N" .. i, UDim2.fromScale(0.6, y), UDim2.fromScale(0.4, 0.1), Enum.Font.GothamMedium, GREEN, Enum.TextXAlignment.Right)}
		end
		update = function(L)
			local on = {}
			for _, x in ipairs(L.tables) do
				if playing(x) and x.area ~= "casino" then table.insert(on, x) end
			end
			for i, r in ipairs(rows) do
				local x = on[i]
				if x then
					r[1].Text = (x.label ~= "" and x.label or tostring(x.game or "Game")) .. (x.area and x.area ~= "" and ("  ·  " .. roomName(x.area)) or "")
					r[2].Text = "● " .. #x.seats .. " playing"
				elseif i == 1 then
					r[1].Text, r[2].Text = "No games on right now.", ""
				elseif i == 2 and #on == 0 then
					r[1].Text, r[2].Text = "Start one at a cabinet!", ""
				else
					r[1].Text, r[2].Text = "", ""
				end
			end
		end

	elseif first == "IN THE HANGOUT" then
		local _, f = layer(part, true)
		label(f, "Title", UDim2.fromScale(0, 0), UDim2.fromScale(0.7, 0.14), Enum.Font.GothamBlack, GOLD).Text = "IN THE HANGOUT"
		local count = label(f, "Count", UDim2.fromScale(0.7, 0.02), UDim2.fromScale(0.3, 0.1), Enum.Font.GothamMedium, DIM, Enum.TextXAlignment.Right)
		local rows = {}
		for i = 1, 9 do
			local y = 0.18 + (i - 1) * 0.091
			local dot = Instance.new("Frame")
			dot.Size = UDim2.new(0, 14, 0, 14)
			dot.Position = UDim2.new(0, 0, y + 0.03, 0)
			dot.BorderSizePixel = 0
			Instance.new("UICorner", dot).CornerRadius = UDim.new(1, 0)
			dot.Parent = f
			local name = label(f, "Name" .. i, UDim2.new(0, 24, y, 0), UDim2.new(0.55, -24, 0.075, 0), Enum.Font.GothamBold, TEXT)
			local where = label(f, "Where" .. i, UDim2.fromScale(0.55, y), UDim2.fromScale(0.45, 0.075), Enum.Font.GothamMedium, DIM, Enum.TextXAlignment.Right)
			rows[i] = {dot = dot, name = name, where = where}
		end
		update = function(L)
			local all = everyone(L)
			count.Text = #all == 1 and "1 person" or (#all .. " people")
			for i, r in ipairs(rows) do
				local q = all[i]
				r.dot.Visible = q ~= nil
				if q then
					r.dot.BackgroundColor3 = SRC_COLOUR[q.src] or TEXT
					r.name.Text = (i == 9 and #all > 9) and ("and " .. (#all - 8) .. " more") or q.n
					r.where.Text = (i == 9 and #all > 9) and "" or (roomName(q.a) .. " · " .. (SRC_NAME[q.src] or q.src))
				else
					r.name.Text, r.where.Text = "", ""
				end
			end
		end

	elseif string.match(first, "^%d%d:%d%d") then
		local _, f = layer(part, true)
		local time = label(f, "Time", UDim2.fromScale(0, 0.08), UDim2.fromScale(1, 0.42), Enum.Font.GothamBlack, TEXT)
		local date = label(f, "Date", UDim2.fromScale(0, 0.54), UDim2.fromScale(1, 0.12), Enum.Font.GothamBold, GOLD)
		label(f, "Tip", UDim2.fromScale(0, 0.76), UDim2.fromScale(1, 0.1), Enum.Font.GothamMedium, DIM).Text =
			"Press M for rooms  ·  / to chat with every world"
		update = function()
			time.Text = (string.gsub(os.date("%I:%M %p"), "^0", ""))
			date.Text = string.upper(os.date("%A, %B ") .. tonumber(os.date("%d")))
		end

	elseif kind == "door" or (string.match(first, "^%d%d$") and room == "hallway") then
		-- a door screen: the export names the room behind it (live.room); older exports only by its words
		local want = string.upper(lines[2] or "")
		local id: string? = part:GetAttribute("LiveRoom")
		local map = workspace:FindFirstChild("ACEMap")
		for _, m in ipairs(map and map:GetChildren() or {}) do
			local nm = string.upper(tostring(m:GetAttribute("Name") or ""))
			if not part:GetAttribute("LiveRoom") and want ~= "" and string.sub(nm, 1, #want) == want then id = m.Name end
		end
		if want == "MINECRAFT" and not id then id = "mcworld" end
		if id then
			local _, f = layer(part, false)
			local t = label(f, "Here", UDim2.fromScale(0, 0), UDim2.fromScale(1, 1), Enum.Font.GothamBold, DIM, Enum.TextXAlignment.Center)
			update = function(L)
				local n = 0
				for _, q in ipairs(everyone(L)) do if q.a == id then n += 1 end end
				t.Text = n == 0 and "Empty" or (n == 1 and "● 1 inside" or ("● " .. n .. " inside"))
				t.TextColor3 = n == 0 and DIM or GREEN
			end
		end

	elseif string.match(first, "^POKER TABLE %d") or string.match(first, "^CANASTA TABLE %d") then
		local felt = string.lower(string.sub(first, 1, 1)) .. string.match(first, "(%d)")
		local _, f = layer(part, true)
		label(f, "Title", UDim2.fromScale(0, 0), UDim2.fromScale(1, 0.3), Enum.Font.GothamBlack, GOLD, Enum.TextXAlignment.Center).Text = first
		local status = label(f, "Status", UDim2.fromScale(0, 0.36), UDim2.fromScale(1, 0.24), Enum.Font.GothamBold, TEXT, Enum.TextXAlignment.Center)
		local seats = label(f, "Seats", UDim2.fromScale(0, 0.68), UDim2.fromScale(1, 0.22), Enum.Font.GothamMedium, DIM, Enum.TextXAlignment.Center)
		update = function(L)
			local t: any = nil
			for _, x in ipairs(L.tables) do if x.area == "cardroom" and x.table == felt then t = x end end
			if t and (#t.seats > 0 or t.inGame) then
				status.Text = (t.status ~= "" and t.status or (t.inGame and "Game on" or "Waiting for players"))
				status.TextColor3 = GREEN
				seats.Text = table.concat(t.seats, ", ") .. (t.watchers > 0 and ("  ·  " .. t.watchers .. " watching") or "")
			else
				status.Text, status.TextColor3 = "Empty table", TEXT
				seats.Text = "Walk up and press E to sit down"
			end
		end

	elseif string.upper(lines[2] or "") == "PRESS START" then
		local game = nearestUse(part, "Game")
		if game then
			local g, f = layer(part, false)
			local t = label(f, "Live", UDim2.fromScale(0, 0), UDim2.fromScale(1, 1), Enum.Font.GothamBlack, GREEN, Enum.TextXAlignment.Center)
			update = function(L)
				local on: any = nil
				for _, x in ipairs(L.tables) do
					if x.game == game and x.area ~= "cardroom" and x.area ~= "casino" and (#x.seats > 0 or x.inGame) then on = x end
				end
				g.Enabled = on ~= nil
				if on then
					t.Text = "● LIVE  ·  " .. #on.seats .. (#on.seats == 1 and " playing" or " playing") .. (on.inGame and "" or "  ·  JOIN")
				end
			end
		end
	end

	if update then
		screens[part] = {part = part, update = update}
		pcall(update, live())
	end
end

for _, p in ipairs(CS:GetTagged("ACEScreen")) do task.spawn(setup, p) end
CS:GetInstanceAddedSignal("ACEScreen"):Connect(function(p) task.spawn(setup, p) end)
CS:GetInstanceRemovedSignal("ACEScreen"):Connect(function(p)
	if screens[p] then
		screens[p] = nil
		local g = playerGui:FindFirstChild("ACEScreen_" .. p:GetFullName())
		if g then g:Destroy() end
	end
end)

while true do
	task.wait(1)
	local L = live()
	for part, s in pairs(screens) do
		if part.Parent then pcall(s.update, L) else screens[part] = nil end
	end
end
