// ============================================================================
// BootScene.js - Asset Loading (sprite sheets from asset pack)
// ============================================================================
// Asset dimensions verified from actual files:
// Character sprites: 4-dir rows, each row height 24px (96/4), frame width varies
// Tileset: 384x640 = 24 cols x 40 rows of 16x16 tiles
// Buildings: various sizes, loaded as single images
// Trees: spritesheets with animation frames

import { ASSET_BASE, TILE_SIZE } from '../config.js';

export class BootScene extends Phaser.Scene {
    constructor() {
        super({ key: 'BootScene' });
    }

    preload() {
        // Phaser 3.80.1 loader bug workaround:
        // fileProcessComplete() doesn't call checkLoadQueue(), and
        // update() (which does) never runs because the game loop
        // doesn't step during preload. Monkey-patch to fix.
        const loader = this.load;
        const origFileProcessComplete = loader.fileProcessComplete.bind(loader);
        loader.fileProcessComplete = function(file) {
            origFileProcessComplete(file);
            // Nudge the queue so next files start loading immediately
            if (loader.list && loader.list.size > 0) {
                loader.checkLoadQueue();
            }
        };

        // Progress bar
        const width = this.cameras.main.width;
        const height = this.cameras.main.height;

        const progressBox = this.add.graphics();
        const progressBar = this.add.graphics();
        progressBox.fillStyle(0x222222, 0.8);
        progressBox.fillRect(width / 2 - 160, height / 2 - 25, 320, 50);

        const loadingText = this.add.text(width / 2, height / 2 - 50, 'Loading Autonomous Nations...', {
            fontFamily: 'monospace', fontSize: '16px', fill: '#ffffff',
        }).setOrigin(0.5);

        const percentText = this.add.text(width / 2, height / 2, '0%', {
            fontFamily: 'monospace', fontSize: '14px', fill: '#ffffff',
        }).setOrigin(0.5);

        const assetText = this.add.text(width / 2, height / 2 + 40, '', {
            fontFamily: 'monospace', fontSize: '11px', fill: '#aaaaaa',
        }).setOrigin(0.5);

        this.load.on('progress', (value) => {
            percentText.setText(Math.floor(value * 100) + '%');
            progressBar.clear();
            progressBar.fillStyle(0x4CAF50, 1);
            progressBar.fillRect(width / 2 - 150, height / 2 - 15, 300 * value, 30);
        });

        this.load.on('filedone', (key) => {
            assetText.setText(key);
        });

        this.load.on('complete', () => {
            progressBar.destroy();
            progressBox.destroy();
            loadingText.destroy();
            percentText.destroy();
            assetText.destroy();
        });

        this.loadAssets();
    }

    loadAssets() {
        const base = ASSET_BASE;

        // Terrain tilesets
        this.load.image('tiles_spring', `${base}/Farm/Tileset/Modular/Tileset Grass Spring.png`);
        this.load.image('tiles_summer', `${base}/Farm/Tileset/Modular/Tileset Grass Summer.png`);
        this.load.image('tiles_fall', `${base}/Farm/Tileset/Modular/Tileset Grass Fall.png`);
        this.load.image('tiles_water_spring', `${base}/Farm/Tileset/Modular/Tileset Grass Water Spring.png`);
        this.load.image('tiles_water_summer', `${base}/Farm/Tileset/Modular/Tileset Grass Water Summer.png`);
        this.load.image('tiles_water_fall', `${base}/Farm/Tileset/Modular/Tileset Grass Water Fall.png`);
        this.load.image('tiles_water_deep_forest', `${base}/Farm/Tileset/Modular/Tileset Grass Water Deep Forest.png`);
        this.load.image('tiles_cliff_spring', `${base}/Farm/Tileset/Modular/Tileset Grass Cliff Tileset Spring.png`);
        this.load.image('tiles_cliff_summer', `${base}/Farm/Tileset/Modular/Tileset Grass Cliff Tileset Summer.png`);
        this.load.image('tiles_cliff_fall', `${base}/Farm/Tileset/Modular/Tileset Grass Cliff Tileset Fall.png`);
        this.load.image('tiles_cliff_deep_forest', `${base}/Farm/Tileset/Modular/Tileset Grass Cliff Tileset Deep Forest.png`);
        this.load.image('tiles_path', `${base}/Farm/Tileset/Modular/Path tiles.png`);
        this.load.image('tiles_cave', `${base}/Farm/Tileset/Modular/Caves.png`);
        this.load.image('tiles_soil', `${base}/Farm/Tileset/Modular/Tilled Soil and wet soil.png`);
        this.load.image('tiles_deep_forest', `${base}/Farm/Tileset/Modular/Tileset Grass Deep Forest.png`);

        // Character sprites - Josh
        this.load.spritesheet('char_josh_idle', `${base}/Character and Portrait/Character/Pre-made/Josh/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_walk', `${base}/Character and Portrait/Character/Pre-made/Josh/Walk.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_run', `${base}/Character and Portrait/Character/Pre-made/Josh/Run.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_axe', `${base}/Character and Portrait/Character/Pre-made/Josh/Axe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_pickaxe', `${base}/Character and Portrait/Character/Pre-made/Josh/Pickaxe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_hoe', `${base}/Character and Portrait/Character/Pre-made/Josh/Hoe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_sword', `${base}/Character and Portrait/Character/Pre-made/Josh/Sword.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_bow', `${base}/Character and Portrait/Character/Pre-made/Josh/Bow and Arrow.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_water', `${base}/Character and Portrait/Character/Pre-made/Josh/Watering.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_damage', `${base}/Character and Portrait/Character/Pre-made/Josh/Damage.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_josh_dead', `${base}/Character and Portrait/Character/Pre-made/Josh/Dead.png`, { frameWidth: 32, frameHeight: 32 });

        // Character sprites - Alex
        this.load.spritesheet('char_alex_idle', `${base}/Character and Portrait/Character/Pre-made/Alex/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_walk', `${base}/Character and Portrait/Character/Pre-made/Alex/Walk.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_run', `${base}/Character and Portrait/Character/Pre-made/Alex/Run.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_sword', `${base}/Character and Portrait/Character/Pre-made/Alex/Sword.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_bow', `${base}/Character and Portrait/Character/Pre-made/Alex/Bow and Arrow.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_pickaxe', `${base}/Character and Portrait/Character/Pre-made/Alex/Pickaxe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_axe', `${base}/Character and Portrait/Character/Pre-made/Alex/Axe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_damage', `${base}/Character and Portrait/Character/Pre-made/Alex/Damage.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_alex_dead', `${base}/Character and Portrait/Character/Pre-made/Alex/Dead.png`, { frameWidth: 32, frameHeight: 32 });

        // Character sprites - Manu
        this.load.spritesheet('char_manu_idle', `${base}/Character and Portrait/Character/Pre-made/Manu/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_walk', `${base}/Character and Portrait/Character/Pre-made/Manu/Walk.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_run', `${base}/Character and Portrait/Character/Pre-made/Manu/Run.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_sword', `${base}/Character and Portrait/Character/Pre-made/Manu/Sword.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_pickaxe', `${base}/Character and Portrait/Character/Pre-made/Manu/Pickaxe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_axe', `${base}/Character and Portrait/Character/Pre-made/Manu/Axe.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_damage', `${base}/Character and Portrait/Character/Pre-made/Manu/Damage.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_manu_dead', `${base}/Character and Portrait/Character/Pre-made/Manu/Dead.png`, { frameWidth: 32, frameHeight: 32 });

        // Character sprites - Lyria
        this.load.spritesheet('char_lyria_idle', `${base}/Character and Portrait/Character/Pre-made/Lyria/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_lyria_walk', `${base}/Character and Portrait/Character/Pre-made/Lyria/Walk.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_lyria_run', `${base}/Character and Portrait/Character/Pre-made/Lyria/Run.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_lyria_sword', `${base}/Character and Portrait/Character/Pre-made/Lyria/sword.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_lyria_bow', `${base}/Character and Portrait/Character/Pre-made/Lyria/Bow and Arrow.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_lyria_damage', `${base}/Character and Portrait/Character/Pre-made/Lyria/damage.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_lyria_dead', `${base}/Character and Portrait/Character/Pre-made/Lyria/dead.png`, { frameWidth: 32, frameHeight: 32 });

        // Character sprites - Tori
        this.load.spritesheet('char_tori_idle', `${base}/Character and Portrait/Character/Pre-made/Tori/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_tori_walk', `${base}/Character and Portrait/Character/Pre-made/Tori/Walk.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('char_tori_run', `${base}/Character and Portrait/Character/Pre-made/Tori/Run.png`, { frameWidth: 32, frameHeight: 32 });

        // Buildings - Houses
        this.load.image('building_house_1', `${base}/Exterior/Houses/1.png`);
        this.load.image('building_house_2', `${base}/Exterior/Houses/2.png`);
        this.load.image('building_house_3', `${base}/Exterior/Houses/3.png`);
        this.load.image('building_house_4', `${base}/Exterior/Houses/4.png`);
        this.load.image('building_house_5', `${base}/Exterior/Houses/5.png`);
        this.load.image('building_house_6', `${base}/Exterior/Houses/6.png`);
        this.load.image('building_house_7', `${base}/Exterior/Houses/7.png`);
        this.load.image('building_house_8', `${base}/Exterior/Houses/8.png`);
        this.load.image('building_tiny_house', `${base}/Exterior/Houses/Tiny House.png`);

        // Buildings - Farm
        this.load.image('building_barn', `${base}/Exterior/Houses/Farm Buildings/Barn/Barn.png`);
        this.load.image('building_silo', `${base}/Exterior/Houses/Farm Buildings/Silo/Silo.png`);
        this.load.image('building_stable', `${base}/Exterior/Houses/Farm Buildings/Stable/Stable.png`);
        this.load.image('building_mill', `${base}/Exterior/Houses/Farm Buildings/Mill/Mill.png`);
        this.load.image('building_greenhouse', `${base}/Exterior/Houses/Farm Buildings/Greenhouse/Greenhouse.png`);
        this.load.image('building_chicken_coop', `${base}/Exterior/Houses/Farm Buildings/Chicken Coop/Chicken Coop.png`);

        // Buildings - NPC houses
        this.load.image('building_blacksmith', `${base}/Exterior/Houses/NPCS houses/Blacksmith.png`);
        this.load.image('building_temple', `${base}/Exterior/Houses/NPCS houses/temple.png`);
        this.load.image('building_school', `${base}/Exterior/Houses/NPCS houses/School.png`);
        this.load.image('building_npc_houses', `${base}/Exterior/Houses/NPCS houses/Houses.png`);

        // Props/structures (spritesheets for animated props)
        this.load.spritesheet('building_well', `${base}/Exterior/Well .png`, { frameWidth: 32, frameHeight: 32 });
        this.load.image('building_chest', `${base}/Exterior/chest.png`);
        this.load.spritesheet('building_bonfire', `${base}/Exterior/bonfire.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('building_scarecrow', `${base}/Exterior/Scarescrow.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.image('building_water_fountain', `${base}/Exterior/Water fountain.png`);

        // Workbench props (32x32 frame spritesheets)
        this.load.spritesheet('prop_barrel', `${base}/Farm/Work Benches/fermentation barrel.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('prop_beehive', `${base}/Farm/Work Benches/Beehive.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('prop_butter_churn', `${base}/Farm/Work Benches/Butter Churn.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('prop_chest', `${base}/Exterior/chest.png`, { frameWidth: 32, frameHeight: 32 });

        // Fences and bridges
        this.load.image('fence_wood', `${base}/Exterior/Fence and Bridge/Fence Wood.png`);
        this.load.image('fence_stone', `${base}/Exterior/Fence and Bridge/Fence Stone.png`);
        this.load.image('fence_iron', `${base}/Exterior/Fence and Bridge/Fence Iron.png`);
        this.load.image('bridge', `${base}/Exterior/Fence and Bridge/Bridge.png`);

        // Trees — clean 32x32 tileset versions (growth stages, no particles)
        this.load.spritesheet('tree_birch', `${base}/Farm/Tree/Common/No Shadow/Birch Tree.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('tree_pine', `${base}/Farm/Tree/Common/No Shadow/Pine Tree.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('tree_maple', `${base}/Farm/Tree/Common/No Shadow/Maple Tree.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('tree_mahogany', `${base}/Farm/Tree/Common/No Shadow/Mahogany Tree.png`, { frameWidth: 32, frameHeight: 32 });

        // Mushrooms, stumps, and wood
        this.load.spritesheet('mushroom', `${base}/Farm/Tree/Deep Forest/Fantasy Mushroom.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('wood_log', `${base}/Farm/Props/wood.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('tree_trunk', `${base}/Farm/Tree/TREE TRUNKS copiar.png`, { frameWidth: 32, frameHeight: 32 });

        // Props - Spring
        this.load.spritesheet('stones', `${base}/Farm/Props/Spring/Stones.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('ground_stones', `${base}/Farm/Props/Spring/Ground stones.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('props_water', `${base}/Farm/Props/Spring/props water.png`, { frameWidth: 16, frameHeight: 16 });

        // Props - Deep Forest
        this.load.spritesheet('props_deep_forest_stones', `${base}/Farm/Props/Deep Forest/deep forest stones.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('props_deep_forest_extras', `${base}/Farm/Props/Deep Forest/Extras.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.image('props_deep_forest_structures', `${base}/Farm/Props/Deep Forest/Stone structures.png`);

        // Props - Summer/Fall
        this.load.spritesheet('props_summer_stones', `${base}/Farm/Props/Summer/Stones Summer.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.image('props_fall_leaf', `${base}/Farm/Props/Fall/Leaf.png`);

        // Work benches
        this.load.image('workbench_anvil', `${base}/Farm/Work Benches/Anvil.png`);
        this.load.image('workbench_furnace', `${base}/Farm/Work Benches/Furnace.png`);

        // Crops - Spring
        this.load.spritesheet('crop_carrot', `${base}/Farm Crops/Spring/Carrot.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_potato', `${base}/Farm Crops/Spring/Potato.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_cabbage', `${base}/Farm Crops/Spring/Cabbage.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_strawberry', `${base}/Farm Crops/Spring/Strawberry.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_onion', `${base}/Farm Crops/Spring/Onion.png`, { frameWidth: 16, frameHeight: 16 });

        // Crops - Summer
        this.load.spritesheet('crop_tomato', `${base}/Farm Crops/Summer/Tomato.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_corn', `${base}/Farm Crops/Summer/Corn.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_wheat', `${base}/Farm Crops/Summer/Wheat.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_sunflower', `${base}/Farm Crops/Summer/Sunflower.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_melon', `${base}/Farm Crops/Summer/Melon.png`, { frameWidth: 16, frameHeight: 16 });

        // Crops - Fall
        this.load.spritesheet('crop_pumpkin', `${base}/Farm Crops/Fall/Pumpkin.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('crop_grapes', `${base}/Farm Crops/Fall/Grapes.png`, { frameWidth: 16, frameHeight: 16 });

        // Fish
        this.load.spritesheet('fish_point', `${base}/Farm/Fish/FishPoint.png`, { frameWidth: 16, frameHeight: 16 });

        // Farm animals
        this.load.spritesheet('animal_chicken', `${base}/Farm Animals/Chicken/Chicken Full.png`, { frameWidth: 16, frameHeight: 16 });
        this.load.spritesheet('animal_sheep', `${base}/Farm Animals/Sheep/Sheep Male.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('animal_cow', `${base}/Farm Animals/Cow/Common Cow/Cow.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('animal_pig', `${base}/Farm Animals/Pig/Pig.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('animal_goat', `${base}/Farm Animals/Goat/Goat Male/Brown/Goat Male Brown.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('animal_duck', `${base}/Farm Animals/Ducks/Duck Full/Duck Full Yellow.png`, { frameWidth: 16, frameHeight: 16 });

        // Forest animals
        this.load.spritesheet('animal_deer', `${base}/Forest Animals/Deer/Male/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('animal_bear', `${base}/Forest Animals/Bear/Brown/Idle.png`, { frameWidth: 48, frameHeight: 48 });
        this.load.image('animal_fox', `${base}/Forest Animals/Fox/Red Fox.png`);
        this.load.image('animal_rabbit', `${base}/Forest Animals/Rabbit/Rabbit Full White.png`);

        // Enemies
        this.load.spritesheet('enemy_slime_idle', `${base}/Enemy/Slimes/Blue/Slime/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('enemy_slime_walk', `${base}/Enemy/Slimes/Blue/Slime/Walk.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('enemy_slime_attack', `${base}/Enemy/Slimes/Blue/Slime/Attack.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('enemy_goblin_idle', `${base}/Enemy/Goblins/Spear Goblin/Idle.png`, { frameWidth: 32, frameHeight: 32 });
        this.load.spritesheet('enemy_goblin_walk', `${base}/Enemy/Goblins/Spear Goblin/Walk.png`, { frameWidth: 32, frameHeight: 32 });

        // UI
        this.load.image('ui_hud', `${base}/UI/HUD.png`);
        this.load.image('ui_bars', `${base}/UI/Bars.png`);
        this.load.image('ui_dialogue', `${base}/UI/dialogue box.png`);
        this.load.image('ui_button', `${base}/UI/button.png`);
        this.load.image('ui_money', `${base}/UI/Money.png`);
        this.load.image('ui_weather', `${base}/UI/weather icons.png`);

        // Icons
        this.load.image('icon_bars_ores', `${base}/Icons/Weapons/All/Bars and ores.png`);
        this.load.image('icon_wood', `${base}/Icons/Weapons/All/Wood.png`);
        this.load.image('icon_stones', `${base}/Icons/Weapons/All/Stones.png`);

        // Portraits
        this.load.image('portrait_josh', `${base}/Character and Portrait/Portrait/Premade/1.png`);
        this.load.image('portrait_alex', `${base}/Character and Portrait/Portrait/Premade/2.png`);
        this.load.image('portrait_lyria', `${base}/Character and Portrait/Portrait/Premade/3.png`);
        this.load.image('portrait_manu', `${base}/Character and Portrait/Portrait/Premade/4.png`);
        this.load.image('portrait_tori', `${base}/Character and Portrait/Portrait/Premade/5.png`);

        // Projectiles
        this.load.image('projectile_arrow', `${base}/Character and Portrait/Character/Others/Arrow/Arrow.png`);
        this.load.image('projectile_magic', `${base}/Character and Portrait/Character/Others/Arrow/Magic.png`);
    }

    create() {
        this.createAnimations();
        this.scene.start('SimulationScene');
    }

    createAnimations() {
        const charConfigs = [
            { prefix: 'char_josh', label: 'josh' },
            { prefix: 'char_alex', label: 'alex' },
            { prefix: 'char_manu', label: 'manu' },
            { prefix: 'char_lyria', label: 'lyria' },
            { prefix: 'char_tori', label: 'tori' },
        ];

        for (const { prefix, label } of charConfigs) {
            // Idle animations (4 frames, 3 rows: down=0-3, left=4-7, up=8-11)
            // Walk: 192px/32=6 frames, 3 rows: down row 0 (0-5), left/right row 1 (6-11), up row 2 (12-17)
            if (this.textures.exists(`${prefix}_idle`)) {
                const idleTex = this.textures.get(`${prefix}_idle`);
                const idleCols = Math.floor(idleTex.source[0].width / 32);
                const idleRows = Math.floor(idleTex.source[0].height / 32);

                this.anims.create({
                    key: `${label}_idle_down`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_idle`, {
                        start: 0, end: Math.min(idleCols - 1, 3),
                    }),
                    frameRate: 6,
                    repeat: -1,
                });
                if (idleRows > 1) {
                    this.anims.create({
                        key: `${label}_idle_side`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_idle`, {
                            start: idleCols, end: idleCols + Math.min(idleCols - 1, 3),
                        }),
                        frameRate: 6,
                        repeat: -1,
                    });
                }
                if (idleRows > 2) {
                    this.anims.create({
                        key: `${label}_idle_up`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_idle`, {
                            start: idleCols * 2, end: idleCols * 2 + Math.min(idleCols - 1, 3),
                        }),
                        frameRate: 6,
                        repeat: -1,
                    });
                }
            }

            // Walk animations
            if (this.textures.exists(`${prefix}_walk`)) {
                const walkTex = this.textures.get(`${prefix}_walk`);
                const walkCols = Math.floor(walkTex.source[0].width / 32);
                const walkRows = Math.floor(walkTex.source[0].height / 32);

                this.anims.create({
                    key: `${label}_walk_down`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_walk`, {
                        start: 0, end: walkCols - 1,
                    }),
                    frameRate: 8,
                    repeat: -1,
                });
                if (walkRows > 1) {
                    this.anims.create({
                        key: `${label}_walk_side`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_walk`, {
                            start: walkCols, end: walkCols * 2 - 1,
                        }),
                        frameRate: 8,
                        repeat: -1,
                    });
                }
                if (walkRows > 2) {
                    this.anims.create({
                        key: `${label}_walk_up`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_walk`, {
                            start: walkCols * 2, end: walkCols * 3 - 1,
                        }),
                        frameRate: 8,
                        repeat: -1,
                    });
                }
            }

            // Run animations
            if (this.textures.exists(`${prefix}_run`)) {
                const runTex = this.textures.get(`${prefix}_run`);
                const runCols = Math.floor(runTex.source[0].width / 32);
                const runRows = Math.floor(runTex.source[0].height / 32);

                this.anims.create({
                    key: `${label}_run_down`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_run`, {
                        start: 0, end: runCols - 1,
                    }),
                    frameRate: 10,
                    repeat: -1,
                });
                if (runRows > 1) {
                    this.anims.create({
                        key: `${label}_run_side`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_run`, {
                            start: runCols, end: runCols * 2 - 1,
                        }),
                        frameRate: 10,
                        repeat: -1,
                    });
                }
                if (runRows > 2) {
                    this.anims.create({
                        key: `${label}_run_up`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_run`, {
                            start: runCols * 2, end: runCols * 3 - 1,
                        }),
                        frameRate: 10,
                        repeat: -1,
                    });
                }
            }

            // Sword attack
            if (this.textures.exists(`${prefix}_sword`)) {
                const swordTex = this.textures.get(`${prefix}_sword`);
                const swordCols = Math.floor(swordTex.source[0].width / 32);
                const swordRows = Math.floor(swordTex.source[0].height / 32);

                this.anims.create({
                    key: `${label}_sword_down`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_sword`, {
                        start: 0, end: swordCols - 1,
                    }),
                    frameRate: 10,
                    repeat: 0,
                });
                if (swordRows > 1) {
                    this.anims.create({
                        key: `${label}_sword_side`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_sword`, {
                            start: swordCols, end: swordCols * 2 - 1,
                        }),
                        frameRate: 10,
                        repeat: 0,
                    });
                }
                if (swordRows > 2) {
                    this.anims.create({
                        key: `${label}_sword_up`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_sword`, {
                            start: swordCols * 2, end: swordCols * 3 - 1,
                        }),
                        frameRate: 10,
                        repeat: 0,
                    });
                }
            }

            // Bow attack
            if (this.textures.exists(`${prefix}_bow`)) {
                const bowTex = this.textures.get(`${prefix}_bow`);
                const bowCols = Math.floor(bowTex.source[0].width / 32);
                const bowRows = Math.floor(bowTex.source[0].height / 32);

                this.anims.create({
                    key: `${label}_bow_down`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_bow`, {
                        start: 0, end: bowCols - 1,
                    }),
                    frameRate: 8,
                    repeat: 0,
                });
                if (bowRows > 1) {
                    this.anims.create({
                        key: `${label}_bow_side`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_bow`, {
                            start: bowCols, end: bowCols * 2 - 1,
                        }),
                        frameRate: 8,
                        repeat: 0,
                    });
                }
            }

            // Tool animations (pickaxe, axe, hoe) - repeat for working citizens
            for (const tool of ['pickaxe', 'axe', 'hoe']) {
                if (this.textures.exists(`${prefix}_${tool}`)) {
                    const toolTex = this.textures.get(`${prefix}_${tool}`);
                    const toolCols = Math.floor(toolTex.source[0].width / 32);
                    const toolRows = Math.floor(toolTex.source[0].height / 32);

                    this.anims.create({
                        key: `${label}_${tool}_down`,
                        frames: this.anims.generateFrameNumbers(`${prefix}_${tool}`, {
                            start: 0, end: toolCols - 1,
                        }),
                        frameRate: 6,
                        repeat: -1,
                    });
                    if (toolRows > 1) {
                        this.anims.create({
                            key: `${label}_${tool}_side`,
                            frames: this.anims.generateFrameNumbers(`${prefix}_${tool}`, {
                                start: toolCols, end: toolCols * 2 - 1,
                            }),
                            frameRate: 6,
                            repeat: -1,
                        });
                    }
                    if (toolRows > 2) {
                        this.anims.create({
                            key: `${label}_${tool}_up`,
                            frames: this.anims.generateFrameNumbers(`${prefix}_${tool}`, {
                                start: toolCols * 2, end: toolCols * 3 - 1,
                            }),
                            frameRate: 6,
                            repeat: -1,
                        });
                    }
                }
            }

            // Damage & Death
            if (this.textures.exists(`${prefix}_damage`)) {
                this.anims.create({
                    key: `${label}_damage`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_damage`, { start: 0, end: 3 }),
                    frameRate: 8,
                    repeat: 0,
                });
            }
            if (this.textures.exists(`${prefix}_dead`)) {
                this.anims.create({
                    key: `${label}_dead`,
                    frames: this.anims.generateFrameNumbers(`${prefix}_dead`, { start: 0, end: 3 }),
                    frameRate: 6,
                    repeat: 0,
                });
            }
        }

        // Enemy animations
        if (this.textures.exists('enemy_slime_idle')) {
            this.anims.create({
                key: 'slime_idle',
                frames: this.anims.generateFrameNumbers('enemy_slime_idle', { start: 0, end: 3 }),
                frameRate: 4,
                repeat: -1,
            });
        }
        if (this.textures.exists('enemy_slime_walk')) {
            this.anims.create({
                key: 'slime_walk',
                frames: this.anims.generateFrameNumbers('enemy_slime_walk', { start: 0, end: 3 }),
                frameRate: 6,
                repeat: -1,
            });
        }
        if (this.textures.exists('enemy_goblin_idle')) {
            this.anims.create({
                key: 'goblin_idle',
                frames: this.anims.generateFrameNumbers('enemy_goblin_idle', { start: 0, end: 3 }),
                frameRate: 4,
                repeat: -1,
            });
        }

        // Tree sway animation
        if (this.textures.exists('tree_birch')) {
            this.anims.create({
                key: 'tree_birch_sway',
                frames: this.anims.generateFrameNumbers('tree_birch', { start: 0, end: 3 }),
                frameRate: 2,
                repeat: -1,
                yoyo: true,
            });
        }

        // Fish spot bubble animation
        if (this.textures.exists('fish_point')) {
            this.anims.create({
                key: 'fish_bubbles',
                frames: this.anims.generateFrameNumbers('fish_point', { start: 0, end: 4 }),
                frameRate: 3,
                repeat: -1,
            });
        }

        // Crop growth (use frame index as growth stage)
        if (this.textures.exists('crop_carrot')) {
            this.anims.create({
                key: 'crop_carrot_grow',
                frames: this.anims.generateFrameNumbers('crop_carrot', { start: 0, end: 7 }),
                frameRate: 0.5,
                repeat: 0,
            });
        }

        // Bonfire flame animation (3 frames of 32x32)
        if (this.textures.exists('building_bonfire')) {
            this.anims.create({
                key: 'bonfire_burn',
                frames: this.anims.generateFrameNumbers('building_bonfire', { start: 0, end: 2 }),
                frameRate: 5,
                repeat: -1,
            });
        }

        // Well animation (32x32 frames, 4 cols x 6 rows)
        if (this.textures.exists('building_well')) {
            this.anims.create({
                key: 'well_idle',
                frames: this.anims.generateFrameNumbers('building_well', { start: 0, end: 3 }),
                frameRate: 2,
                repeat: -1,
            });
        }

        // Animal idle
        if (this.textures.exists('animal_deer')) {
            this.anims.create({
                key: 'deer_idle',
                frames: this.anims.generateFrameNumbers('animal_deer', { start: 0, end: 1 }),
                frameRate: 2,
                repeat: -1,
            });
        }
    }
}
