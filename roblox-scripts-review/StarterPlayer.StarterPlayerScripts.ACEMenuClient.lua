-- ACE games menu: draws whatever menu the games server sends (see server/bridge_menus.py in games.aceclan.lol),
-- so every game with a menu works here without this script knowing its rules. Opened by the Games button, or a
-- ProximityPrompt with an "ACEMenu" attribute ("lobby", or a room like "casino-roulette-1" to sit straight down).

local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local PPS = game:GetService("ProximityPromptService")
local RunService = game:GetService("RunService")

local player = Players.LocalPlayer
local Link = RS:WaitForChild("ACELink")
local MenuRemote: RemoteEvent = Link:WaitForChild("MenuRemote")

-- ---- Look -----------------------------------------------------------------------------------------------------
local C = {
	bg = Color3.fromRGB(23, 20, 31), panel = Color3.fromRGB(33, 29, 44), card = Color3.fromRGB(45, 40, 60),
	text = Color3.fromRGB(240, 236, 228), dim = Color3.fromRGB(160, 152, 170), gold = Color3.fromRGB(242, 182, 64),
	go = Color3.fromRGB(64, 170, 110), bad = Color3.fromRGB(205, 70, 70), win = Color3.fromRGB(242, 182, 64),
	button = Color3.fromRGB(62, 55, 82),
}
local CARD = {
	red = {Color3.fromRGB(250, 248, 242), Color3.fromRGB(196, 36, 48)}, black = {Color3.fromRGB(250, 248, 242), Color3.fromRGB(25, 25, 30)},
	back = {Color3.fromRGB(70, 52, 120), Color3.fromRGB(200, 190, 230)}, gold = {Color3.fromRGB(242, 182, 64), Color3.fromRGB(40, 30, 10)},
	blue = {Color3.fromRGB(46, 84, 170), Color3.fromRGB(255, 255, 255)}, green = {Color3.fromRGB(46, 140, 80), Color3.fromRGB(255, 255, 255)},
	purple = {Color3.fromRGB(110, 60, 170), Color3.fromRGB(255, 255, 255)}, grey = {Color3.fromRGB(80, 76, 92), Color3.fromRGB(235, 232, 240)},
}
local TONE = {go = C.go, bad = C.bad, win = C.win, dim = C.dim}

local function corner(parent: Instance, r: number?)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, r or 8)
	c.Parent = parent
end

local function pad(parent: Instance, n: number)
	local p = Instance.new("UIPadding")
	p.PaddingTop, p.PaddingBottom = UDim.new(0, n), UDim.new(0, n)
	p.PaddingLeft, p.PaddingRight = UDim.new(0, n), UDim.new(0, n)
	p.Parent = parent
end

local HttpService = game:GetService("HttpService")
local UIS = game:GetService("UserInputService")
local SoundService = game:GetService("SoundService")
local TravelRemote: RemoteEvent? = Link:WaitForChild("TravelRemote", 30) :: RemoteEvent?

local function list(parent: Instance, horizontal: boolean?, gap: number?)
	local l = Instance.new("UIListLayout")
	l.FillDirection = horizontal and Enum.FillDirection.Horizontal or Enum.FillDirection.Vertical
	l.Wraps = horizontal == true
	l.Padding = UDim.new(0, gap or 6)
	l.SortOrder = Enum.SortOrder.LayoutOrder
	l.Parent = parent
	return l
end

local function label(parent: Instance, text: string, size: number?, colour: Color3?, bold: boolean?): TextLabel
	local t = Instance.new("TextLabel")
	t.BackgroundTransparency = 1
	t.Size = UDim2.new(1, 0, 0, 0)
	t.AutomaticSize = Enum.AutomaticSize.Y
	t.TextWrapped = true
	t.TextXAlignment = Enum.TextXAlignment.Left
	t.Font = bold and Enum.Font.GothamBold or Enum.Font.Gotham
	t.TextSize = size or 16
	t.TextColor3 = colour or C.text
	t.Text = text
	t.Parent = parent
	return t
end

local function button(parent: Instance, text: string, tone: string?, off: boolean?, onClick: (() -> ())?): TextButton
	local b = Instance.new("TextButton")
	b.AutomaticSize = Enum.AutomaticSize.XY
	b.Size = UDim2.fromOffset(0, 36)
	b.BackgroundColor3 = off and C.panel or (TONE[tone or ""] or C.button)
	b.TextColor3 = off and C.dim or (tone == "win" and Color3.fromRGB(30, 22, 5) or C.text)
	b.Font = Enum.Font.GothamBold
	b.TextSize = 16
	b.Text = text
	b.AutoButtonColor = not off
	b.TextWrapped = true
	corner(b, 8)
	local p = Instance.new("UIPadding")
	p.PaddingLeft, p.PaddingRight = UDim.new(0, 12), UDim.new(0, 12)
	p.PaddingTop, p.PaddingBottom = UDim.new(0, 8), UDim.new(0, 8)
	p.Parent = b
	local limit = Instance.new("UISizeConstraint")
	limit.MaxSize = Vector2.new(560, 200)
	limit.Parent = b
	b.Parent = parent
	if onClick and not off then b.Activated:Connect(onClick) end
	return b
end

-- ---- Window ---------------------------------------------------------------------------------------------------
local gui = Instance.new("ScreenGui")
gui.Name = "ACEMenu"
gui.ResetOnSpawn = false
gui.IgnoreGuiInset = false
gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
gui.Parent = player:WaitForChild("PlayerGui")

local openButton = button(gui, "ACE Games", "win")
openButton.AnchorPoint = Vector2.new(0, 0)
openButton.Position = UDim2.new(0, 12, 0, 60)

local win = Instance.new("Frame")
win.Name = "Window"
win.AnchorPoint = Vector2.new(0.5, 0.5)
win.Position = UDim2.fromScale(0.5, 0.5)
win.Size = UDim2.new(0.92, 0, 0.86, 0)
win.BackgroundColor3 = C.bg
win.Visible = false
win.Parent = gui
corner(win, 14)
local maxSize = Instance.new("UISizeConstraint")
maxSize.MaxSize = Vector2.new(720, 820)
maxSize.Parent = win
local stroke = Instance.new("UIStroke")
stroke.Color = C.gold
stroke.Transparency = 0.6
stroke.Thickness = 2
stroke.Parent = win

local header = Instance.new("Frame")
header.BackgroundColor3 = C.panel
header.Size = UDim2.new(1, 0, 0, 64)
header.Parent = win
corner(header, 14)
pad(header, 10)
local titleLabel = label(header, "ACE Games", 22, C.gold, true)
titleLabel.Size = UDim2.new(1, -150, 0, 24)
titleLabel.AutomaticSize = Enum.AutomaticSize.None
titleLabel.TextTruncate = Enum.TextTruncate.AtEnd
local subLabel = label(header, "", 15, C.dim)
subLabel.Position = UDim2.fromOffset(0, 26)
subLabel.Size = UDim2.new(1, -150, 0, 18)
subLabel.AutomaticSize = Enum.AutomaticSize.None
subLabel.TextTruncate = Enum.TextTruncate.AtEnd
local infoLabel = label(header, "", 15, C.text, true)
infoLabel.TextXAlignment = Enum.TextXAlignment.Right
infoLabel.AnchorPoint = Vector2.new(1, 0)
infoLabel.Position = UDim2.new(1, -44, 0, 0)
infoLabel.Size = UDim2.fromOffset(110, 44)
infoLabel.AutomaticSize = Enum.AutomaticSize.None
local closeButton = button(header, "X", nil)
closeButton.AutomaticSize = Enum.AutomaticSize.None
closeButton.Size = UDim2.fromOffset(36, 36)
closeButton.AnchorPoint = Vector2.new(1, 0)
closeButton.Position = UDim2.new(1, 0, 0, 0)

local body = Instance.new("ScrollingFrame")
body.Position = UDim2.fromOffset(0, 70)
body.Size = UDim2.new(1, 0, 1, -70 - 44)
body.BackgroundTransparency = 1
body.BorderSizePixel = 0
body.ScrollBarThickness = 6
body.AutomaticCanvasSize = Enum.AutomaticSize.Y
body.CanvasSize = UDim2.new()
body.Parent = win
pad(body, 12)
list(body, false, 10)

local footer = Instance.new("Frame")
footer.BackgroundTransparency = 1
footer.AnchorPoint = Vector2.new(0, 1)
footer.Position = UDim2.new(0, 0, 1, 0)
footer.Size = UDim2.new(1, 0, 0, 44)
footer.Parent = win
pad(footer, 6)
list(footer, true, 8)

local toast = label(gui, "", 17, C.text, true)
toast.AnchorPoint = Vector2.new(0.5, 1)
toast.Position = UDim2.new(0.5, 0, 1, -24)
toast.Size = UDim2.fromOffset(460, 0)
toast.TextXAlignment = Enum.TextXAlignment.Center
toast.BackgroundColor3 = Color3.fromRGB(40, 32, 50)
toast.BackgroundTransparency = 0.05
toast.Visible = false
toast.ZIndex = 20
corner(toast, 10)
pad(toast, 10)
local toastAt = 0

local function showToast(text: string)
	toast.Text = text
	toast.Visible = true
	local at = os.clock()
	toastAt = at
	task.delay(3.5, function()
		if toastAt == at then toast.Visible = false end
	end)
end

-- ---- Asking for a number, some text or a choice -----------------------------------------------------------------
local askFrame = Instance.new("Frame")
askFrame.AnchorPoint = Vector2.new(0.5, 0.5)
askFrame.Position = UDim2.fromScale(0.5, 0.5)
askFrame.Size = UDim2.fromOffset(380, 0)
askFrame.AutomaticSize = Enum.AutomaticSize.Y
askFrame.BackgroundColor3 = C.panel
askFrame.Visible = false
askFrame.ZIndex = 10
askFrame.Parent = gui
corner(askFrame, 12)
pad(askFrame, 14)
list(askFrame, false, 10)

local function setPath(t: any, path: string, value: any)
	local parts = string.split(path, ".")
	for i = 1, #parts - 1 do
		if type(t[parts[i]]) ~= "table" then t[parts[i]] = {} end
		t = t[parts[i]]
	end
	t[parts[#parts]] = value
end

local function deepCopy(t: any): any
	if type(t) ~= "table" then return t end
	local o = {}
	for k, v in pairs(t) do o[k] = deepCopy(v) end
	return o
end

local function ask(spec: any, done: (any) -> ())
	for _, c in ipairs(askFrame:GetChildren()) do
		if not c:IsA("UIListLayout") and not c:IsA("UIPadding") and not c:IsA("UICorner") then c:Destroy() end
	end
	local head = label(askFrame, tostring(spec.label or ""), 18, C.gold, true)
	head.ZIndex = 11
	local row = Instance.new("Frame")
	row.BackgroundTransparency = 1
	row.Size = UDim2.new(1, 0, 0, 0)
	row.AutomaticSize = Enum.AutomaticSize.Y
	row.Parent = askFrame
	list(row, true, 8)
	if spec.kind == "choice" then
		for _, c in ipairs(spec.choices or {}) do
			local b = button(row, tostring(c[2]), tostring(c[1]) == tostring(spec.def) and "go" or nil, false, function()
				askFrame.Visible = false
				done(c[1])
			end)
			b.ZIndex = 11
		end
	else
		local box = Instance.new("TextBox")
		box.Size = UDim2.new(1, 0, 0, 40)
		box.BackgroundColor3 = C.card
		box.TextColor3 = C.text
		box.Font = Enum.Font.Gotham
		box.TextSize = 18
		box.ClearTextOnFocus = false
		box.PlaceholderText = spec.kind == "number" and ((spec.min and spec.max) and ("%d to %d"):format(spec.min, spec.max) or "A number") or "Type here"
		box.Text = spec.def ~= nil and tostring(spec.def) or ""
		box.ZIndex = 11
		box.Parent = row
		corner(box, 8)
		local function submit()
			local v: any = box.Text
			if spec.kind == "number" then
				v = tonumber((string.gsub(v, "[,%s$]", "")))
				if not v then showToast("Type a number.") return end
				if spec.min and v < spec.min then v = spec.min end
				if spec.max and v > spec.max then v = spec.max end
				if spec.prefix then v = tostring(spec.prefix) .. tostring(math.floor(v)) end
			elseif v == "" then
				return
			end
			askFrame.Visible = false
			done(v)
		end
		box.FocusLost:Connect(function(enter) if enter then submit() end end)
		local ok = button(row, "OK", "go", false, submit)
		ok.ZIndex = 11
	end
	local cancel = button(askFrame, "Cancel", nil, false, function() askFrame.Visible = false end)
	cancel.ZIndex = 11
	askFrame.Visible = true
end

-- ---- State ----------------------------------------------------------------------------------------------------
local current: any = nil          -- {room, game, menu}
local lobby: any = nil
local menuAt = 0
local chip = 0
local picks: {[number]: {boolean}} = {}
local pickKey = ""
local lobbyTab = "games"
local pendingRoom: string? = nil
local focusGame: string? = nil    -- opened from a cabinet: show that game first
local focusNote: string? = nil

local function send(op: any)
	MenuRemote:FireServer("op", op)
end

local function act(b: any, extra: any?)
	local data = deepCopy(b.act or {})
	if extra then for k, v in pairs(extra) do data[k] = v end end
	if b.chip then
		local key = current and current.menu and current.menu.chips and current.menu.chips.key or "amount"
		data[key] = chip
	end
	if b.ask then
		ask(b.ask, function(v)
			setPath(data, b.ask.key, v)
			send({op = "action", data = data})
		end)
	else
		send({op = "action", data = data})
	end
end

local render: () -> ()
local renderedKey = ""

local function clearBody()
	for _, c in ipairs(body:GetChildren()) do
		if c:IsA("GuiObject") then c:Destroy() end
	end
	for _, c in ipairs(footer:GetChildren()) do
		if c:IsA("GuiObject") then c:Destroy() end
	end
end

local function block(order: number): Frame
	local f = Instance.new("Frame")
	f.BackgroundTransparency = 1
	f.Size = UDim2.new(1, -4, 0, 0)
	f.AutomaticSize = Enum.AutomaticSize.Y
	f.LayoutOrder = order
	f.Parent = body
	return f
end

local function drawSection(sec: any, i: number)
	local f = block(i)
	list(f, false, 6)
	if sec.label and sec.label ~= "" then
		label(f, sec.label, 14, C.dim, true)
	end
	if sec.kind == "text" then
		label(f, sec.text or "", 17, TONE[sec.tone or ""] or C.text, sec.tone == "win" or sec.tone == "go")
	elseif sec.kind == "cards" then
		local row = Instance.new("Frame")
		row.BackgroundTransparency = 1
		row.Size = UDim2.new(1, 0, 0, 0)
		row.AutomaticSize = Enum.AutomaticSize.Y
		row.Parent = f
		list(row, true, 6)
		if sec.pick and not picks[i] then
			picks[i] = {}
			for k = 1, #sec.cards do picks[i][k] = false end
		end
		for k, cd in ipairs(sec.cards or {}) do
			local look = CARD[cd.c or "grey"] or CARD.grey
			local long = #(cd.t or "") > 4
			local b = Instance.new("TextButton")
			b.Size = long and UDim2.fromOffset(116, 64) or UDim2.fromOffset(56, 78)
			b.BackgroundColor3 = look[1]
			b.TextColor3 = look[2]
			b.Font = Enum.Font.GothamBold
			b.TextSize = long and 13 or 22
			b.TextWrapped = true
			b.Text = cd.t or ""
			b.AutoButtonColor = cd.act ~= nil or sec.pick ~= nil
			b.Parent = row
			corner(b, 8)
			local on = cd.on
			if sec.pick then on = picks[i][k] end
			if on then
				local s = Instance.new("UIStroke")
				s.Color = C.gold
				s.Thickness = 3
				s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
				s.Parent = b
				if sec.pick then
					local tag = label(b, "HELD", 11, C.gold, true)
					tag.TextXAlignment = Enum.TextXAlignment.Center
					tag.Position = UDim2.new(0, 0, 1, 2)
				end
			end
			if sec.pick then
				b.Activated:Connect(function()
					picks[i][k] = not picks[i][k]
					render()
				end)
			elseif cd.act then
				b.Activated:Connect(function() send({op = "action", data = cd.act}) end)
			end
		end
	elseif sec.kind == "rows" then
		for _, r in ipairs(sec.rows or {}) do
			local rowF = Instance.new("Frame")
			rowF.Size = UDim2.new(1, 0, 0, 30)
			rowF.BackgroundColor3 = r.hl and Color3.fromRGB(70, 58, 30) or C.panel
			rowF.Parent = f
			corner(rowF, 6)
			pad(rowF, 6)
			local l = label(rowF, r.t or "", 15, r.dim and C.dim or C.text, r.hl)
			l.Size = UDim2.new(0.6, 0, 1, 0)
			l.AutomaticSize = Enum.AutomaticSize.None
			l.TextTruncate = Enum.TextTruncate.AtEnd
			local rr = label(rowF, r.r or "", 15, r.dim and C.dim or C.text)
			rr.AnchorPoint = Vector2.new(1, 0)
			rr.Position = UDim2.fromScale(1, 0)
			rr.Size = UDim2.new(0.4, 0, 1, 0)
			rr.AutomaticSize = Enum.AutomaticSize.None
			rr.TextXAlignment = Enum.TextXAlignment.Right
			rr.TextTruncate = Enum.TextTruncate.AtEnd
		end
	elseif sec.kind == "buttons" then
		local row = Instance.new("Frame")
		row.BackgroundTransparency = 1
		row.Size = UDim2.new(1, 0, 0, 0)
		row.AutomaticSize = Enum.AutomaticSize.Y
		row.Parent = f
		list(row, true, 8)
		for _, b in ipairs(sec.buttons or {}) do
			button(row, b.label or "?", b.tone, b.off, function()
				local extra = nil
				if b.pick then
					for si, s in ipairs(current.menu.sections) do
						if s.pick == b.pick and picks[si] then extra = {[b.pick] = picks[si]} end
					end
				end
				act(b, extra)
			end)
		end
	end
end

local function drawLobby()
	titleLabel.Text = "ACE Games"
	subLabel.Text = "Play with the clan, right here"
	infoLabel.Text = ""
	local tabs = block(0)
	list(tabs, true, 8)
	for _, t in ipairs({{"games", "Games"}, {"casino", "Casino"}, {"bingo", "Bingo cards"}}) do
		button(tabs, t[2], lobbyTab == t[1] and "win" or nil, false, function()
			lobbyTab = t[1]
			render()
		end)
	end
	if not lobby then
		label(block(1), "Loading the games...", 16, C.dim)
		return
	end
	local order = 1
	local function card(title: string, sub: string, btns: {{any}})
		local f = block(order)
		order += 1
		f.BackgroundTransparency = 0
		f.BackgroundColor3 = C.panel
		corner(f, 10)
		pad(f, 10)
		list(f, false, 4)
		label(f, title, 18, C.text, true)
		if sub ~= "" then label(f, sub, 14, C.dim) end
		local row = Instance.new("Frame")
		row.BackgroundTransparency = 1
		row.Size = UDim2.new(1, 0, 0, 0)
		row.AutomaticSize = Enum.AutomaticSize.Y
		row.Parent = f
		list(row, true, 8)
		for _, b in ipairs(btns) do button(row, b[1], b[2], false, b[3]) end
	end
	if lobbyTab == "games" and focusGame then
		local known = nil
		for _, g in ipairs(lobby.games or {}) do if g.game == focusGame then known = g end end
		if focusNote then label(block(order), focusNote, 15, C.dim); order += 1 end
		if not known then
			card("Not in Roblox yet", "This game can't be played here yet. Pick another game below.",
				{{"Show all games", "win", function() focusGame = nil; focusNote = nil; render() end}})
		else
			for _, r in ipairs(lobby.rooms or {}) do
				if r.game == focusGame then
					card(r.name .. "  (room " .. r.room .. ")", table.concat(r.people or {}, ", ") .. (r.inGame and " · playing now" or " · in the lobby"),
						{{"Join", "go", function() send({op = "join", room = r.room}) end},
						 {"Watch", nil, function() send({op = "join", room = r.room, spectate = true}) end}})
				end
			end
			card(known.name, known.blurb or "", {{"New room", "win", function() send({op = "create", game = known.game}) end},
				{"All games", nil, function() focusGame = nil; focusNote = nil; render() end}})
		end
	elseif lobbyTab == "games" then
		for _, r in ipairs(lobby.rooms or {}) do
			card(r.name .. "  (room " .. r.room .. ")", table.concat(r.people or {}, ", ") .. (r.inGame and " · playing now" or " · in the lobby"),
				{{"Join", "go", function() send({op = "join", room = r.room}) end},
				 {"Watch", nil, function() send({op = "join", room = r.room, spectate = true}) end}})
		end
		for _, g in ipairs(lobby.games or {}) do
			if g.game ~= "bingo" then
				card(g.name, g.blurb or "", {{"New room", "win", function() send({op = "create", game = g.game}) end}})
			end
		end
		card("Got a room code?", "Type the 4-letter code of a room someone made", {{"Enter code", nil, function()
			ask({label = "Room code", kind = "text"}, function(v) send({op = "join", room = v}) end)
		end}})
	elseif lobbyTab == "casino" then
		for _, t in ipairs(lobby.tables or {}) do
			local people = t.people or {}
			card(t.label, #people > 0 and ("At the table: " .. table.concat(people, ", ")) or "Nobody here yet",
				{{"Sit down", "go", function() send({op = "join", room = t.room}) end}})
		end
	else
		for _, cd in ipairs(lobby.cards or {}) do
			card(cd.name, (cd.online > 0 and (cd.online .. " here now") or "") .. (cd.locked and " · predictions locked" or ""),
				{{"Open", "go", function() send({op = "join", room = cd.room}) end}})
		end
		card("New Bingo card", "Everyone writes predictions, then stamps them when they happen", {{"Make a card", "win", function()
			ask({label = "Name the card", kind = "text"}, function(v) send({op = "create", game = "bingo", options = {name = v}}) end)
		end}})
	end
end

render = function()
	local scrollAt = body.CanvasPosition
	local sameView = renderedKey == ((current and current.room or "lobby") .. lobbyTab .. tostring(focusGame))
	renderedKey = (current and current.room or "lobby") .. lobbyTab .. tostring(focusGame)
	task.defer(function() if sameView then body.CanvasPosition = scrollAt end end)
	clearBody()
	local m = current and current.menu
	if not current or not current.room or not m then
		drawLobby()
		return
	end
	titleLabel.Text = m.title or ""
	subLabel.Text = (m.sub or "") .. (m.room and #m.room == 4 and ("  ·  room " .. m.room) or "")
	if m.chips then
		local values = m.chips.values or {}
		if not table.find(values, chip) then chip = values[math.min(2, #values)] or 1 end
		local f = block(0)
		list(f, true, 6)
		label(f, "Chip", 14, C.dim, true).Size = UDim2.fromOffset(40, 30)
		for _, v in ipairs(values) do
			local b = button(f, "$" .. tostring(v), v == chip and "win" or nil, false, function()
				chip = v
				render()
			end)
			b.TextSize = 14
		end
	end
	for i, sec in ipairs(m.sections or {}) do drawSection(sec, i) end
	if m.log and #m.log > 0 then
		local f = block(1000)
		list(f, false, 2)
		label(f, "What's happening", 13, C.dim, true)
		for _, l in ipairs(m.log) do
			label(f, l.t or "", 13, TONE[l.tone or ""] or C.dim)
		end
	end
	button(footer, "Leave room", "bad", false, function() send({op = "leave"}) end)
	button(footer, "Games list", nil, false, function()
		lobbyTab = "games"
		current = {menu = nil, room = current.room, browsing = true}
		render()
	end)
end

local function tables(): {any}
	local raw = Link:GetAttribute("Tables")
	local ok, t = pcall(HttpService.JSONDecode, HttpService, raw or "[]")
	return ok and type(t) == "table" and t or {}
end

local function open(room: string?)
	win.Visible = true
	openButton.Visible = false
	MenuRemote:FireServer("open")
	focusGame, focusNote = nil, nil
	if room and string.sub(room, 1, 5) == "game:" then
		-- an arcade cabinet: that game's rooms and a New room button
		if not (current and current.room) then
			focusGame = string.sub(room, 6)
			lobbyTab = "games"
		end
	elseif room and string.sub(room, 1, 5) == "felt:" then
		-- a Card Room felt: sit in the game that's on it, or start one (it lands on a free felt)
		local felt = string.sub(room, 6)
		local on = nil
		for _, t in ipairs(tables()) do
			if t.table == felt and t.area == "cardroom" then on = t end
		end
		if on and on.room and not (current and current.room == on.room) then
			send({op = "join", room = on.room})
		elseif not (current and current.room) then
			focusGame = on and on.game or (string.sub(felt, 1, 1) == "c" and "canasta" or "poker")
			focusNote = "Nobody's playing on this table yet. Start a game and it shows on a free table in every world."
			lobbyTab = "games"
		end
	elseif room and room ~= "lobby" and (not current or current.room ~= room) then
		send({op = "join", room = room})
	end
	render()
end

local function close()
	win.Visible = false
	askFrame.Visible = false
	openButton.Visible = true
	MenuRemote:FireServer("close")
end

-- ---- Your turn: a sound, and the button flashes while the menu is closed -------------------------------------
local ping = Instance.new("Sound")
ping.SoundId = "rbxasset://sounds/electronicpingshort.wav"
ping.Volume = 0.6
ping.Parent = SoundService
local wasTurn = false
local function turnAlert(on: boolean)
	if on and not wasTurn then
		ping:Play()
		if not win.Visible then showToast("Your turn! Open the game to play.") end
	end
	wasTurn = on
end

-- ---- Quick travel between the Hangout's rooms (M) -----------------------------------------------------------
local travelButton = button(gui, "Rooms (M)", nil)
travelButton.Position = UDim2.new(0, 12, 0, 104)
local travelFrame = Instance.new("Frame")
travelFrame.Position = UDim2.new(0, 12, 0, 148)
travelFrame.Size = UDim2.fromOffset(230, 0)
travelFrame.AutomaticSize = Enum.AutomaticSize.Y
travelFrame.BackgroundColor3 = C.bg
travelFrame.Visible = false
travelFrame.Parent = gui
corner(travelFrame, 10)
pad(travelFrame, 8)
list(travelFrame, false, 4)

local function fillTravel()
	for _, c in ipairs(travelFrame:GetChildren()) do if c:IsA("GuiButton") or c:IsA("TextLabel") then c:Destroy() end end
	local map = workspace:FindFirstChild("ACEMap")
	if not map or not map:GetAttribute("Ready") then
		label(travelFrame, "The rooms are still loading...", 14, C.dim)
		return
	end
	local here = player:GetAttribute("Area")
	local i = 0
	local function go(id: string, name: string)
		i += 1
		local b = button(travelFrame, name, id == here and "win" or nil, false, function()
			travelFrame.Visible = false
			if TravelRemote then TravelRemote:FireServer(id) end
		end)
		b.AutomaticSize = Enum.AutomaticSize.Y
		b.Size = UDim2.new(1, 0, 0, 30)
		b.TextSize = 14
		b.TextXAlignment = Enum.TextXAlignment.Left
		b.LayoutOrder = i
	end
	for _, r in ipairs(map:GetChildren()) do
		if r:IsA("Model") then go(r.Name, tostring(r:GetAttribute("Name") or r.Name)) end
	end
	go("mcworld", "Shared build world")
end

local function toggleTravel()
	travelFrame.Visible = not travelFrame.Visible
	if travelFrame.Visible then fillTravel() end
end
travelButton.Activated:Connect(toggleTravel)
UIS.InputBegan:Connect(function(input, processed)
	if processed then return end
	if input.KeyCode == Enum.KeyCode.M then toggleTravel() end
end)

openButton.Activated:Connect(function() open(nil) end)
closeButton.Activated:Connect(close)

PPS.PromptTriggered:Connect(function(prompt)
	local where = prompt:GetAttribute("ACEMenu")
	if type(where) == "string" then open(where) end
end)

MenuRemote.OnClientEvent:Connect(function(kind, data)
	if kind == "state" then
		local key = data.menu and data.menu.sections and #data.menu.sections or 0
		local newKey = tostring(data.room) .. ":" .. tostring(data.menu and data.menu.title) .. ":" .. tostring(data.menu and data.menu.sub)
		if newKey ~= pickKey then picks = {} pickKey = newKey end
		current = data
		menuAt = os.clock()
		turnAlert(data.menu ~= nil and data.menu.turn == true)
		if data.room and not win.Visible then
			openButton.Text = "Back to the game"
		elseif not data.room then
			openButton.Text = "ACE Games"
		end
		if win.Visible then render() end
	elseif kind == "lobby" then
		lobby = data
		if win.Visible and (not current or not current.room or current.browsing) then render() end
	elseif kind == "toast" then
		showToast(tostring(data))
	elseif kind == "offline" then
		if win.Visible then
			subLabel.Text = tostring(data)
		end
	end
end)

-- The clock and the wallet in the corner
RunService.Heartbeat:Connect(function()
	if not win.Visible then return end
	local m = current and current.room and current.menu
	if not m then
		infoLabel.Text = ""
		return
	end
	local parts = {}
	if m.timer then
		local left = math.max(0, m.timer - (os.clock() - menuAt))
		table.insert(parts, ("%d s"):format(math.ceil(left)))
	end
	if m.wallet then table.insert(parts, "$" .. tostring(m.wallet)) end
	infoLabel.Text = table.concat(parts, "\n")
end)

-- The Back to the game button pulses gold while it's your turn and the menu is closed
RunService.Heartbeat:Connect(function()
	if openButton.Visible and wasTurn then
		openButton.Text = "Your turn! Back to the game"
		local k = (math.sin(os.clock() * 6) + 1) / 2
		openButton.BackgroundColor3 = C.win:Lerp(C.bad, k * 0.6)
	elseif openButton.Visible then
		openButton.BackgroundColor3 = C.win
		if openButton.Text == "Your turn! Back to the game" then openButton.Text = "Back to the game" end
	end
end)
