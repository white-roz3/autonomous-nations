// ============================================================================
// main.js - Phaser 3 Game Configuration and Scene Registration
// ============================================================================

import { BootScene } from './scenes/BootScene.js?v=9';
import { SimulationScene } from './scenes/SimulationScene.js';
import { WorldScene } from './scenes/WorldScene.js';
import { GameScene } from './scenes/GameScene.js';
import { NationScene } from './scenes/NationScene.js?v=9';
import { UIScene } from './scenes/UIScene.js';
import { NationUIScene } from './scenes/NationUIScene.js';

const config = {
    type: Phaser.AUTO,
    parent: 'game-container',
    width: window.innerWidth,
    height: window.innerHeight,
    backgroundColor: '#1a1a2e',
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    physics: {
        default: 'arcade',
        arcade: {
            gravity: { y: 0 },
            debug: false,
        },
    },
    scene: [BootScene, SimulationScene, WorldScene, NationScene, UIScene, NationUIScene, GameScene],
    scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    dom: {
        createContainer: true,
    },
    loader: {
        maxParallelDownloads: 12,
    },
};

// Create game instance
const game = new Phaser.Game(config);

// Handle window resize
window.addEventListener('resize', () => {
    game.scale.resize(window.innerWidth, window.innerHeight);
});

// Expose game globally for debugging
window.game = game;

// Store reference for config panel
window.gameInstance = game;
