--!strict
-- ACE Link shared settings: where the shared build world sits and how Minecraft blocks look as parts.
-- Used by the server (ACELinkServer) and the builder tool (ACEBuildClient).
local Shared = {}

Shared.BLOCK = 3                                   -- studs per block (a Roblox character is about 2 blocks tall)
Shared.ORIGIN = Vector3.new(160, 0, -80)           -- the corner of the shared build world (block 0,0,0)
Shared.MAP_SCALE = 3.2                             -- studs per Hangout metre (ACEMapServer: the Hangout's rooms)
Shared.MAP_ROW_Z = 600                             -- the Hangout's rooms stand in a row along x at this z

function Shared.cellToWorld(x: number, y: number, z: number): Vector3
	local b = Shared.BLOCK
	return Shared.ORIGIN + Vector3.new((x + 0.5) * b, (y + 0.5) * b, (z + 0.5) * b)
end

function Shared.worldToCell(p: Vector3): (number, number, number)
	local r = (p - Shared.ORIGIN) / Shared.BLOCK
	return math.floor(r.X), math.floor(r.Y), math.floor(r.Z)
end

-- Minecraft yaw (0 = facing +Z) <-> a Roblox rotation about Y
function Shared.yawToCFrame(pos: Vector3, f: number): CFrame
	return CFrame.new(pos) * CFrame.Angles(0, math.pi - math.rad(f), 0)
end

function Shared.cframeToYaw(cf: CFrame): number
	local lv = cf.LookVector
	return 180 - math.deg(math.atan2(-lv.X, -lv.Z))
end

local COLOURS = {
	white = Color3.fromRGB(234, 236, 237), orange = Color3.fromRGB(241, 118, 20), magenta = Color3.fromRGB(190, 70, 180),
	light_blue = Color3.fromRGB(58, 175, 217), yellow = Color3.fromRGB(249, 198, 40), lime = Color3.fromRGB(112, 185, 26),
	pink = Color3.fromRGB(238, 141, 172), gray = Color3.fromRGB(63, 68, 72), light_gray = Color3.fromRGB(142, 142, 135),
	cyan = Color3.fromRGB(21, 138, 145), purple = Color3.fromRGB(122, 42, 173), blue = Color3.fromRGB(53, 57, 157),
	brown = Color3.fromRGB(114, 72, 41), green = Color3.fromRGB(84, 109, 27), red = Color3.fromRGB(161, 39, 35),
	black = Color3.fromRGB(21, 21, 26),
}
local COLOUR_ORDER = {"light_blue", "light_gray", "white", "orange", "magenta", "yellow", "lime", "pink", "gray", "cyan",
	"purple", "blue", "brown", "green", "red", "black"}

local WOODS = {
	oak = Color3.fromRGB(162, 130, 78), spruce = Color3.fromRGB(114, 84, 48), birch = Color3.fromRGB(196, 179, 123),
	jungle = Color3.fromRGB(160, 115, 80), acacia = Color3.fromRGB(168, 90, 50), dark_oak = Color3.fromRGB(66, 43, 20),
	mangrove = Color3.fromRGB(117, 54, 48), cherry = Color3.fromRGB(226, 178, 172), bamboo = Color3.fromRGB(193, 173, 80),
	crimson = Color3.fromRGB(101, 48, 70), warped = Color3.fromRGB(43, 104, 99), pale_oak = Color3.fromRGB(228, 218, 216),
}
local WOOD_ORDER = {"dark_oak", "pale_oak", "oak", "spruce", "birch", "jungle", "acacia", "mangrove", "cherry", "bamboo", "crimson", "warped"}

-- name pattern -> {colour, material, transparency, solid(collides), shape}
local RULES: {{any}} = {
	{"grass_block", Color3.fromRGB(95, 159, 53), Enum.Material.Grass},
	{"dirt_path", Color3.fromRGB(148, 121, 65), Enum.Material.Ground},
	{"dirt", Color3.fromRGB(134, 96, 67), Enum.Material.Ground},
	{"farmland", Color3.fromRGB(110, 75, 50), Enum.Material.Ground},
	{"podzol", Color3.fromRGB(91, 63, 24), Enum.Material.Ground},
	{"mud", Color3.fromRGB(60, 57, 60), Enum.Material.Mud},
	{"clay", Color3.fromRGB(160, 166, 179), Enum.Material.Ground},
	{"red_sand", Color3.fromRGB(190, 102, 33), Enum.Material.Sand},
	{"sandstone", Color3.fromRGB(216, 203, 155), Enum.Material.Sandstone},
	{"sand", Color3.fromRGB(219, 207, 163), Enum.Material.Sand},
	{"gravel", Color3.fromRGB(131, 127, 126), Enum.Material.Pebble},
	{"snow", Color3.fromRGB(249, 254, 254), Enum.Material.Snow},
	{"ice", Color3.fromRGB(145, 183, 253), Enum.Material.Ice, 0.2},
	{"water", Color3.fromRGB(63, 118, 228), Enum.Material.Glass, 0.55, false},
	{"lava", Color3.fromRGB(207, 92, 20), Enum.Material.Neon, 0, false},
	{"glass", Color3.fromRGB(200, 225, 235), Enum.Material.Glass, 0.6},
	{"leaves", Color3.fromRGB(60, 120, 40), Enum.Material.LeafyGrass, 0.1},
	{"bricks", Color3.fromRGB(150, 97, 83), Enum.Material.Brick},
	{"brick", Color3.fromRGB(150, 97, 83), Enum.Material.Brick},
	{"deepslate", Color3.fromRGB(80, 80, 82), Enum.Material.Slate},
	{"cobble", Color3.fromRGB(122, 122, 122), Enum.Material.Cobblestone},
	{"andesite", Color3.fromRGB(136, 136, 137), Enum.Material.Rock},
	{"diorite", Color3.fromRGB(188, 188, 188), Enum.Material.Rock},
	{"granite", Color3.fromRGB(149, 103, 86), Enum.Material.Granite},
	{"basalt", Color3.fromRGB(80, 80, 85), Enum.Material.Basalt},
	{"blackstone", Color3.fromRGB(42, 36, 41), Enum.Material.Basalt},
	{"obsidian", Color3.fromRGB(20, 18, 30), Enum.Material.Glass},
	{"netherrack", Color3.fromRGB(97, 38, 38), Enum.Material.Rock},
	{"quartz", Color3.fromRGB(235, 229, 222), Enum.Material.Marble},
	{"bedrock", Color3.fromRGB(85, 85, 85), Enum.Material.Rock},
	{"stone", Color3.fromRGB(125, 125, 125), Enum.Material.Slate},
	{"ore", Color3.fromRGB(125, 125, 125), Enum.Material.Rock},
	{"iron_block", Color3.fromRGB(220, 220, 220), Enum.Material.Metal},
	{"gold_block", Color3.fromRGB(246, 208, 61), Enum.Material.Metal},
	{"diamond_block", Color3.fromRGB(98, 237, 228), Enum.Material.Metal},
	{"emerald_block", Color3.fromRGB(42, 203, 87), Enum.Material.Metal},
	{"lapis_block", Color3.fromRGB(31, 67, 140), Enum.Material.SmoothPlastic},
	{"redstone_block", Color3.fromRGB(175, 24, 5), Enum.Material.SmoothPlastic},
	{"copper", Color3.fromRGB(192, 107, 79), Enum.Material.Metal},
	{"bookshelf", Color3.fromRGB(117, 94, 59), Enum.Material.Wood},
	{"hay_block", Color3.fromRGB(166, 136, 38), Enum.Material.Fabric},
	{"pumpkin", Color3.fromRGB(198, 118, 24), Enum.Material.SmoothPlastic},
	{"melon", Color3.fromRGB(111, 145, 30), Enum.Material.SmoothPlastic},
	{"torch", Color3.fromRGB(255, 200, 90), Enum.Material.Neon, 0, false, "small"},
	{"lantern", Color3.fromRGB(255, 190, 90), Enum.Material.Neon, 0, false, "small"},
	{"glowstone", Color3.fromRGB(255, 220, 140), Enum.Material.Neon},
	{"sea_lantern", Color3.fromRGB(200, 230, 225), Enum.Material.Neon},
	{"flower", Color3.fromRGB(230, 80, 90), Enum.Material.Grass, 0, false, "small"},
	{"short_grass", Color3.fromRGB(95, 159, 53), Enum.Material.Grass, 0.3, false, "plant"},
	{"tall_grass", Color3.fromRGB(95, 159, 53), Enum.Material.Grass, 0.3, false, "plant"},
	{"fern", Color3.fromRGB(80, 140, 45), Enum.Material.Grass, 0.3, false, "plant"},
	{"sapling", Color3.fromRGB(80, 140, 45), Enum.Material.Grass, 0.3, false, "plant"},
	{"door", nil, Enum.Material.WoodPlanks, 0, false, "thin"},
	{"trapdoor", nil, Enum.Material.WoodPlanks, 0, true, "slab"},
	{"fence", nil, Enum.Material.WoodPlanks, 0, true, "post"},
	{"wall", Color3.fromRGB(122, 122, 122), Enum.Material.Cobblestone, 0, true, "post"},
	{"pane", Color3.fromRGB(200, 225, 235), Enum.Material.Glass, 0.6, true, "thin"},
	{"carpet", nil, Enum.Material.Fabric, 0, true, "carpet"},
	{"rail", Color3.fromRGB(120, 110, 100), Enum.Material.Metal, 0, false, "carpet"},
	{"chest", Color3.fromRGB(160, 110, 40), Enum.Material.Wood},
	{"crafting_table", Color3.fromRGB(140, 100, 60), Enum.Material.Wood},
	{"furnace", Color3.fromRGB(110, 110, 110), Enum.Material.Cobblestone},
	{"log", nil, Enum.Material.Wood},
	{"wood", nil, Enum.Material.Wood},
	{"stem", nil, Enum.Material.Wood},
	{"planks", nil, Enum.Material.WoodPlanks},
	{"wool", nil, Enum.Material.Fabric},
	{"concrete_powder", nil, Enum.Material.Sand},
	{"concrete", nil, Enum.Material.SmoothPlastic},
	{"terracotta", Color3.fromRGB(152, 94, 67), Enum.Material.Slate},
}

local cache: {[string]: any} = {}

export type Look = {colour: Color3, material: Enum.Material, transparency: number, solid: boolean, shape: string, hidden: boolean}

-- How a block state like "minecraft:oak_stairs[facing=east]" looks as a part.
function Shared.look(state: string): Look
	local hit = cache[state]
	if hit then return hit end
	local name = string.gsub(string.gsub(state, "^[%w_]+:", ""), "%[.*$", "")
	local out: Look = {colour = Color3.fromRGB(150, 150, 150), material = Enum.Material.SmoothPlastic, transparency = 0,
		solid = true, shape = "full", hidden = false}
	if name == "air" or name == "cave_air" or name == "void_air" or name == "barrier" or name == "light"
		or name == "structure_void" then
		out.hidden = true
	else
		local colourName: string? = nil
		for _, c in ipairs(COLOUR_ORDER) do
			if string.find(name, "^" .. c .. "_") then colourName = c break end
		end
		local woodName: string? = nil
		for _, w in ipairs(WOOD_ORDER) do
			if string.find(name, w, 1, true) then woodName = w break end
		end
		local matched = false
		for _, r in ipairs(RULES) do
			if string.find(name, r[1], 1, true) then
				out.colour = r[2] or (colourName and COLOURS[colourName]) or (woodName and WOODS[woodName]) or out.colour
				out.material = r[3]
				out.transparency = r[4] or 0
				if r[5] == false then out.solid = false end
				out.shape = r[6] or "full"
				matched = true
				break
			end
		end
		if not matched then
			if colourName then out.colour = COLOURS[colourName]
			elseif woodName then out.colour = WOODS[woodName]; out.material = Enum.Material.WoodPlanks end
		end
		if colourName and (string.find(name, "stained_glass", 1, true)) then out.colour = COLOURS[colourName] end
		if string.find(name, "log", 1, true) or string.find(name, "_wood", 1, true) then
			out.colour = (woodName and WOODS[woodName] or out.colour):Lerp(Color3.new(0, 0, 0), 0.35)
		end
		if string.find(name, "_slab", 1, true) then
			out.shape = string.find(state, "type=top", 1, true) and "slabtop" or string.find(state, "type=double", 1, true) and "full" or "slab"
		end
	end
	cache[state] = out
	return out
end

-- Does this block hide the faces of the blocks next to it (so hidden runs needn't be drawn)?
function Shared.occludes(state: string): boolean
	local l = Shared.look(state)
	return not l.hidden and l.shape == "full" and l.transparency == 0
end

-- A Minecraft block name as a short label for the palette ("oak_planks" -> "Oak Planks")
function Shared.label(name: string): string
	local s = string.gsub(string.gsub(name, "^[%w_]+:", ""), "_", " ")
	return (string.gsub(s, "(%a)([%w]*)", function(a, b) return string.upper(a) .. b end))
end

return Shared
