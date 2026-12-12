-- ACE Builder: place and break blocks in the shared build world (the same world as the Minecraft server and the
-- Hangout's Minecraft World room). Click/tap a block to build on it; switch to Break to remove blocks.

local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local UIS = game:GetService("UserInputService")
local RunService = game:GetService("RunService")

local tool = script.Parent :: Tool
local player = Players.LocalPlayer
local Link = RS:WaitForChild("ACELink")
local Shared = require(Link:WaitForChild("Shared"))
local BuildRemote: RemoteEvent = Link:WaitForChild("BuildRemote")
local world = workspace:WaitForChild("ACEBuildWorld")

local block = "oak_planks"
local breaking = false
local B = Shared.BLOCK

-- ---- Palette --------------------------------------------------------------------------------------------------
local gui = Instance.new("ScreenGui")
gui.Name = "ACEBuilder"
gui.ResetOnSpawn = false
gui.Enabled = false
gui.Parent = player:WaitForChild("PlayerGui")

local bar = Instance.new("Frame")
bar.AnchorPoint = Vector2.new(0.5, 1)
bar.Position = UDim2.new(0.5, 0, 1, -76)
bar.Size = UDim2.new(0.8, 0, 0, 132)
bar.BackgroundColor3 = Color3.fromRGB(23, 20, 31)
bar.BackgroundTransparency = 0.1
bar.Parent = gui
Instance.new("UICorner", bar).CornerRadius = UDim.new(0, 10)

local status = Instance.new("TextLabel")
status.BackgroundTransparency = 1
status.Size = UDim2.new(1, -200, 0, 26)
status.Position = UDim2.fromOffset(10, 4)
status.Font = Enum.Font.GothamBold
status.TextSize = 15
status.TextXAlignment = Enum.TextXAlignment.Left
status.TextColor3 = Color3.fromRGB(240, 236, 228)
status.Parent = bar

local modeButton = Instance.new("TextButton")
modeButton.AnchorPoint = Vector2.new(1, 0)
modeButton.Position = UDim2.new(1, -8, 0, 4)
modeButton.Size = UDim2.fromOffset(180, 28)
modeButton.Font = Enum.Font.GothamBold
modeButton.TextSize = 15
modeButton.TextColor3 = Color3.new(1, 1, 1)
modeButton.Parent = bar
Instance.new("UICorner", modeButton).CornerRadius = UDim.new(0, 8)

local scroll = Instance.new("ScrollingFrame")
scroll.Position = UDim2.fromOffset(8, 36)
scroll.Size = UDim2.new(1, -16, 1, -42)
scroll.BackgroundTransparency = 1
scroll.ScrollBarThickness = 5
scroll.AutomaticCanvasSize = Enum.AutomaticSize.X
scroll.ScrollingDirection = Enum.ScrollingDirection.X
scroll.CanvasSize = UDim2.new()
scroll.Parent = bar
local grid = Instance.new("UIGridLayout")
grid.CellSize = UDim2.fromOffset(78, 40)
grid.CellPadding = UDim2.fromOffset(6, 6)
grid.FillDirection = Enum.FillDirection.Vertical
grid.FillDirectionMaxCells = 2
grid.SortOrder = Enum.SortOrder.LayoutOrder
grid.Parent = scroll

local swatches: {[string]: TextButton} = {}

local function refreshMode()
	modeButton.Text = breaking and "Mode: Break (B)" or "Mode: Build (B)"
	modeButton.BackgroundColor3 = breaking and Color3.fromRGB(205, 70, 70) or Color3.fromRGB(64, 170, 110)
	for name, s in pairs(swatches) do
		local st = s:FindFirstChildOfClass("UIStroke")
		if st then st.Enabled = (name == block) and not breaking end
	end
end

local function buildPalette()
	local list = string.split(world:GetAttribute("Placeable") or "", ",")
	for _, c in ipairs(scroll:GetChildren()) do if c:IsA("TextButton") then c:Destroy() end end
	table.clear(swatches)
	for i, name in ipairs(list) do
		if name ~= "" then
			local look = Shared.look("minecraft:" .. name)
			local s = Instance.new("TextButton")
			s.LayoutOrder = i
			s.BackgroundColor3 = look.colour
			s.Text = Shared.label(name)
			s.TextWrapped = true
			s.TextSize = 11
			s.Font = Enum.Font.GothamBold
			local h, sat, v = look.colour:ToHSV()
			s.TextColor3 = v > 0.6 and Color3.new(0, 0, 0) or Color3.new(1, 1, 1)
			s.Parent = scroll
			Instance.new("UICorner", s).CornerRadius = UDim.new(0, 6)
			local st = Instance.new("UIStroke")
			st.Color = Color3.fromRGB(242, 182, 64)
			st.Thickness = 3
			st.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
			st.Enabled = false
			st.Parent = s
			s.Activated:Connect(function()
				block = name
				breaking = false
				refreshMode()
			end)
			swatches[name] = s
		end
	end
	refreshMode()
end
world:GetAttributeChangedSignal("Placeable"):Connect(buildPalette)
buildPalette()

modeButton.Activated:Connect(function()
	breaking = not breaking
	refreshMode()
end)

-- ---- Aiming ---------------------------------------------------------------------------------------------------
local ghost = Instance.new("Part")
ghost.Anchored = true
ghost.CanCollide = false
ghost.CanQuery = false
ghost.CanTouch = false
ghost.Size = Vector3.new(B + 0.1, B + 0.1, B + 0.1)
ghost.Transparency = 0.6
ghost.Material = Enum.Material.Neon

local pointer: Vector2? = nil

local function target(): (number?, number?, number?)
	local cam = workspace.CurrentCamera
	local at = pointer or UIS:GetMouseLocation()
	local ray = cam:ViewportPointToRay(at.X, at.Y)
	local params = RaycastParams.new()
	params.FilterType = Enum.RaycastFilterType.Include
	params.FilterDescendantsInstances = {world}
	local hit = workspace:Raycast(ray.Origin, ray.Direction * 200, params)
	if not hit then return nil end
	local p = breaking and (hit.Position - hit.Normal * 0.2) or (hit.Position + hit.Normal * 0.2)
	if hit.Instance.Name == "Footprint" then
		if breaking then return nil end
		p = hit.Position + Vector3.new(0, 0.2, 0)
	end
	local size = world:GetAttribute("Size")
	local x, y, z = Shared.worldToCell(p)
	if not size or x < 0 or y < 0 or z < 0 or x >= size.X or y >= size.Y or z >= size.Z then return nil end
	return x, y, z
end

RunService.RenderStepped:Connect(function()
	if not gui.Enabled then return end
	local online, ready = world:GetAttribute("Online"), world:GetAttribute("Ready")
	status.Text = not ready and "The shared world is loading..." or (not online and tostring(world:GetAttribute("Status") or "Offline"))
		or (breaking and "Click a block to break it" or ("Building with " .. Shared.label(block)))
	local x, y, z = target()
	if x then
		ghost.Position = Shared.cellToWorld(x, y :: number, z :: number)
		ghost.Color = breaking and Color3.fromRGB(255, 80, 80) or Shared.look("minecraft:" .. block).colour
		ghost.Parent = workspace
	else
		ghost.Parent = nil
	end
end)

tool.Activated:Connect(function()
	local x, y, z = target()
	if x then
		BuildRemote:FireServer(x, y, z, breaking and "minecraft:air" or ("minecraft:" .. block))
	end
end)

UIS.TouchTapInWorld:Connect(function(pos, processed)
	if not processed then pointer = pos end
end)

UIS.InputBegan:Connect(function(input, processed)
	if processed or not gui.Enabled then return end
	if input.KeyCode == Enum.KeyCode.B then
		breaking = not breaking
		refreshMode()
	end
end)

tool.Equipped:Connect(function() gui.Enabled = true end)
tool.Unequipped:Connect(function()
	gui.Enabled = false
	ghost.Parent = nil
end)
