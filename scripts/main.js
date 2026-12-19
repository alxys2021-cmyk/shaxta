import { world, system, ItemStack } from "@minecraft/server";

// ==================== НАСТРОЙКИ ====================
const ACTIVATE_DELAY_MS = 60 * 1000;          // 60 сек до активации
const EVENT_DURATION_MS = 10 * 60 * 1000;     // 10 минут длится
const SPAWN_INTERVAL_MS = 5 * 1000;           // каждые 5 сек спавн обсидиана
const AUTO_EVENT_INTERVAL_MS = 50 * 60 * 1000; // авто ивент раз в 50 минут
const SPAWN_RADIUS = 30;                      // радиус спавна обсидиана
const LOOT_RADIUS = 35;                       // радиус для лута при ломании

const activeMines = new Map();
let lastAutoEvent = 0;

// ==================== ~70 ЦЕННЫХ ПРЕДМЕТОВ ДЛЯ ЛУТА ====================
const MINE_LOOT = [
  // Незерит и снаряжение
  "minecraft:netherite_ingot", "minecraft:netherite_block", "minecraft:netherite_scrap",
  "minecraft:ancient_debris", "minecraft:netherite_sword", "minecraft:netherite_pickaxe",
  "minecraft:netherite_axe", "minecraft:netherite_shovel", "minecraft:netherite_hoe",
  "minecraft:netherite_helmet", "minecraft:netherite_chestplate", "minecraft:netherite_leggings",
  "minecraft:netherite_boots",
  // Алмаз
  "minecraft:diamond_block", "minecraft:diamond", "minecraft:diamond_sword",
  "minecraft:diamond_pickaxe", "minecraft:diamond_axe", "minecraft:diamond_shovel",
  "minecraft:diamond_hoe", "minecraft:diamond_helmet", "minecraft:diamond_chestplate",
  "minecraft:diamond_leggings", "minecraft:diamond_boots", "minecraft:diamond_horse_armor",
  // Изумруд
  "minecraft:emerald_block", "minecraft:emerald",
  // Золото/железо/медь
  "minecraft:gold_block", "minecraft:gold_ingot", "minecraft:golden_apple",
  "minecraft:enchanted_golden_apple", "minecraft:iron_block", "minecraft:iron_ingot",
  "minecraft:copper_block", "minecraft:copper_ingot",
  // Уникальные/редкие
  "minecraft:nether_star", "minecraft:elytra", "minecraft:dragon_egg", "minecraft:dragon_breath",
  "minecraft:beacon", "minecraft:conduit", "minecraft:totem_of_undying", "minecraft:shulker_box",
  "minecraft:end_crystal", "minecraft:trident", "minecraft:enchanted_book", "minecraft:heart_of_the_sea",
  "minecraft:nautilus_shell", "minecraft:shulker_shell", "minecraft:ghast_tear",
  // Руды и минералы
  "minecraft:lapis_block", "minecraft:redstone_block", "minecraft:quartz_block",
  "minecraft:amethyst_block", "minecraft:echo_shard", "minecraft:blaze_rod",
  "minecraft:ender_pearl", "minecraft:ender_eye", "minecraft:magma_cream", "minecraft:phantom_membrane",
  // Ценные блоки
  "minecraft:ender_chest", "minecraft:obsidian", "minecraft:crying_obsidian", "minecraft:glowstone",
  "minecraft:sea_lantern", "minecraft:end_stone", "minecraft:end_portal_frame", "minecraft:enchanting_table"
];

function getRandomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// ==================== ПРИВЕТСТВИЕ ====================
world.afterEvents.playerSpawn.subscribe((eventData) => {
  if (eventData.initialSpawn) {
    eventData.player.sendMessage("§a[Система] Мод «Смертельная Шахта» загружен!");
    eventData.player.sendMessage("§eКрафт: 3 незеритовых блока, 24 алмаза, 15 обсидиана, 14 золота → поставь любой блок.");
    eventData.player.sendMessage("§eПоставь полученный обсидиан, чтобы запустить шахту.");
  }
});

// ==================== КРАФТ ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
  const player = eventData.player;
  const block = eventData.block;

  if (block.typeId === "minecraft:obsidian") return;

  const inv = player.getComponent("inventory").container;
  let netherite = 0, diamond = 0, obsidian = 0, gold = 0;

  for (let i = 0; i < inv.size; i++) {
    const it = inv.getItem(i);
    if (!it) continue;
    if (it.typeId === "minecraft:netherite_block") netherite += it.amount;
    if (it.typeId === "minecraft:diamond") diamond += it.amount;
    if (it.typeId === "minecraft:obsidian") obsidian += it.amount;
    if (it.typeId === "minecraft:gold_ingot") gold += it.amount;
  }

  if (netherite >= 3 && diamond >= 24 && obsidian >= 15 && gold >= 14) {
    removeItemById(inv, "minecraft:netherite_block", 3);
    removeItemById(inv, "minecraft:diamond", 24);
    removeItemById(inv, "minecraft:obsidian", 15);
    removeItemById(inv, "minecraft:gold_ingot", 14);

    const mineItem = new ItemStack("minecraft:obsidian", 1);
    mineItem.nameTag = "§4Смертельная Шахта";
    mineItem.setLore([
      "§7Поставь на землю, чтобы запустить шахту!",
      "§0crafted_deadly_mine"
    ]);

    try {
      inv.addItem(mineItem);
      player.sendMessage("§a[Крафт] Успешно! Ты получил «Смертельную Шахту».");
    } catch (e) {
      player.dimension.spawnItem(mineItem, player.location);
      player.sendMessage("§cИнвентарь полон, предмет выпал на землю.");
    }
  }
});

// ==================== АКТИВАЦИЯ ШАХТЫ ====================
world.afterEvents.playerPlaceBlock.subscribe((eventData) => {
  const player = eventData.player;
  const block = eventData.block;

  if (block.typeId !== "minecraft:obsidian") return;

  const item = player.getComponent("inventory").container.getItem(player.selectedSlotIndex);
  if (!item) return;

  let lore = [];
  try { lore = item.getLore() || []; } catch (e) {}
  const isCrafted = (item.nameTag === "§4Смертельная Шахта") && lore.some(line => line.includes("crafted_deadly_mine"));
  if (!isCrafted) return;

  block.setType("minecraft:air");
  const inv = player.getComponent("inventory").container;
  const slot = player.selectedSlotIndex;
  const cur = inv.getItem(slot);
  if (cur) {
    if (cur.amount > 1) { cur.amount -= 1; inv.setItem(slot, cur); }
    else inv.setItem(slot, undefined);
  }

  startDeadlyMine(player, { x: block.x, y: block.y, z: block.z });
});

// ==================== ЗАПУСК ШАХТЫ ====================
function startDeadlyMine(player, location) {
  const key = `${location.x},${location.y},${location.z}`;
  activeMines.set(key, {
    location,
    startTime: Date.now(),
    activated: false,
    nextSpawn: 0,
    endTime: Date.now() + EVENT_DURATION_MS + ACTIVATE_DELAY_MS
  });

  world.sendMessage(`§4[Смертельная Шахта] §e${player.name} активировал шахту! Через 60 секунд она начнёт работать.`);
  world.sendMessage(`§cКоординаты: X=${location.x}, Y=${location.y}, Z=${location.z}`);
}

// ==================== СПАВН ОБСИДИАНА ====================
function spawnMineBlock(mine) {
  const overworld = world.getDimension("overworld");
  const { x, y, z } = mine.location;

  const angle = Math.random() * Math.PI * 2;
  const dist = getRandomInt(5, SPAWN_RADIUS);
  const bx = x + Math.floor(Math.cos(angle) * dist);
  const bz = z + Math.floor(Math.sin(angle) * dist);

  let by = y;
  for (let scanY = y + 5; scanY >= y - 10; scanY--) {
    const b = overworld.getBlock({ x: bx, y: scanY, z: bz });
    if (b && b.typeId === "minecraft:air") { by = scanY; break; }
  }

  const block = overworld.getBlock({ x: bx, y: by, z: bz });
  if (!block) return;

  block.setType("minecraft:obsidian");
}

// ==================== ТИКЕР ШАХТЫ ====================
system.runInterval(() => {
  const now = Date.now();

  for (const [key, mine] of activeMines.entries()) {
    if (!mine.activated && now >= mine.startTime + ACTIVATE_DELAY_MS) {
      mine.activated = true;
      mine.nextSpawn = now;
      world.sendMessage(`§4[Смертельная Шахта] §eШахта активирована! Обсидиан с лутом начинает появляться!`);
    }

    if (mine.activated && now >= mine.nextSpawn && now < mine.endTime) {
      mine.nextSpawn = now + SPAWN_INTERVAL_MS;
      spawnMineBlock(mine);
    }

    if (now >= mine.endTime) {
      activeMines.delete(key);
      world.sendMessage(`§4[Смертельная Шахта] §7Шахта исчезла. Ивент завершён.`);
    }
  }
}, 1000);

// ==================== ЛУТ ПРИ ЛОМАНИИ ====================
world.afterEvents.playerBreakBlock.subscribe((eventData) => {
  const player = eventData.player;
  const block = eventData.block;

  if (block.typeId !== "minecraft:obsidian") return;

  for (const [key, mine] of activeMines.entries()) {
    if (!mine.activated) continue;
    const dx = block.x - mine.location.x;
    const dy = block.y - mine.location.y;
    const dz = block.z - mine.location.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (dist <= LOOT_RADIUS) {
      const lootId = MINE_LOOT[Math.floor(Math.random() * MINE_LOOT.length)];
      const item = new ItemStack(lootId, 1);
      try {
        player.getComponent("inventory").container.addItem(item);
        player.sendMessage(`§a[Шахта] Ты нашёл: ${lootId.replace("minecraft:", "")}`);
      } catch (e) {
        player.dimension.spawnItem(item, player.location);
        player.sendMessage(`§a[Шахта] Лут выпал на землю: ${lootId.replace("minecraft:", "")}`);
      }
      return;
    }
  }
});

// ==================== АВТО-ИВЕНТ РАЗ В 50 МИНУТ ====================
system.runInterval(() => {
  const now = Date.now();
  if (now - lastAutoEvent >= AUTO_EVENT_INTERVAL_MS) {
    lastAutoEvent = now;

    const players = world.getPlayers();
    if (players.length === 0) return;

    const player = players[0];
    const x = Math.floor(player.location.x) + getRandomInt(-100, 100);
    const z = Math.floor(player.location.z) + getRandomInt(-100, 100);

    const overworld = world.getDimension("overworld");
    let groundY = 70;
    for (let sy = 100; sy >= 0; sy--) {
      const b = overworld.getBlock({ x, y: sy, z });
      if (b && b.typeId === "minecraft:air") { groundY = sy; break; }
    }

    startDeadlyMine(player, { x, y: groundY, z });
  }
}, 60 * 1000);

// ==================== ВСПОМОГАТЕЛЬНЫЕ ====================
function removeItemById(inventory, typeId, amount) {
  let remaining = amount;
  for (let i = 0; i < inventory.size && remaining > 0; i++) {
    const item = inventory.getItem(i);
    if (item && item.typeId === typeId) {
      if (item.amount > remaining) {
        item.amount -= remaining;
        inventory.setItem(i, item);
        remaining = 0;
      } else {
        remaining -= item.amount;
        inventory.setItem(i, undefined);
      }
    }
  }
}
