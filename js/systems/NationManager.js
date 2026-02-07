// ============================================================================
// NationManager.js - Nation State: resources, buildings, tech, population
// ============================================================================

import { NATIONS, RESOURCE_TYPES, BUILDINGS, RESOURCE_TICK_INTERVAL } from '../config.js';
import { eventBus, EVENTS } from './EventBus.js';

export class NationManager {
    constructor(scene) {
        this.scene = scene;
        this.nations = {};
        this.resourceTickTimer = 0;
    }

    init(mapGenerator) {
        this.mapGenerator = mapGenerator;
        // Initialize each nation
        for (const [id, def] of Object.entries(NATIONS)) {
            const center = mapGenerator.getSettlementCenter(id);
            this.nations[id] = {
                id,
                name: def.name,
                color: def.color,
                colorHex: def.colorHex,
                resources: { ...def.startResources },
                storage: {
                    food: 500,
                    wood: 300,
                    stone: 300,
                    iron: 200,
                    gold: 100,
                    knowledge: 100,
                },
                population: 0,       // tracked by CitizenManager
                maxPopulation: 10,    // increased by houses
                buildings: [],        // Building entity refs
                citizens: [],         // Citizen entity refs
                settlementCenter: center,
                territory: mapGenerator.nationTerritories[id] || [],
                militaryStrength: 0,
                techLevel: 0,
                orders: [],           // pending orders from NationAgent
                stats: {
                    totalFoodProduced: 0,
                    totalWoodGathered: 0,
                    totalStoneGathered: 0,
                    totalIronMined: 0,
                    totalGoldMined: 0,
                    battlesWon: 0,
                    battlesLost: 0,
                    citizensBorn: 0,
                    citizensDied: 0,
                    buildingsBuilt: 0,
                    tradesCompleted: 0,
                },
                specialty: def.specialty,
                disposition: def.disposition,
            };
        }
    }

    update(delta) {
        this.resourceTickTimer += delta;
        if (this.resourceTickTimer >= RESOURCE_TICK_INTERVAL) {
            this.resourceTickTimer = 0;
            this.processResourceTick();
        }
    }

    processResourceTick() {
        for (const nation of Object.values(this.nations)) {
            // Consume food for population
            const foodConsumption = nation.citizens.length * 0.5;
            this.removeResource(nation.id, 'food', foodConsumption);

            // Building production
            for (const building of nation.buildings) {
                if (building.isConstructed && building.config && building.config.produces) {
                    for (const [resource, amount] of Object.entries(building.config.produces)) {
                        this.addResource(nation.id, resource, amount);
                    }
                }
            }

            // Update max population based on houses
            let popCap = 10; // base
            for (const building of nation.buildings) {
                if (building.config && building.config.popCap) {
                    popCap += building.config.popCap;
                }
            }
            nation.maxPopulation = popCap;

            // Update military strength
            let military = 0;
            for (const citizen of nation.citizens) {
                if (citizen.job === 'soldier' && citizen.isAlive) {
                    military += citizen.attack + citizen.defense;
                }
            }
            nation.militaryStrength = military;

            // Specialty bonus
            switch (nation.specialty) {
                case 'farming':
                    this.addResource(nation.id, 'food', 1);
                    break;
                case 'mining':
                    this.addResource(nation.id, 'stone', 0.5);
                    this.addResource(nation.id, 'iron', 0.3);
                    break;
                case 'fishing':
                    this.addResource(nation.id, 'food', 0.8);
                    this.addResource(nation.id, 'knowledge', 0.2);
                    break;
                case 'hunting':
                    this.addResource(nation.id, 'food', 0.6);
                    break;
            }
        }
    }

    addResource(nationId, type, amount) {
        const nation = this.nations[nationId];
        if (!nation) return false;
        const max = nation.storage[type] || 999;
        const prev = nation.resources[type] || 0;
        nation.resources[type] = Math.min(prev + amount, max);

        if (amount > 5) {
            eventBus.emit(EVENTS.NATION_RESOURCE_CHANGED, {
                nationId,
                type,
                amount,
                total: nation.resources[type],
            });
        }
        return true;
    }

    removeResource(nationId, type, amount) {
        const nation = this.nations[nationId];
        if (!nation) return 0;
        const available = nation.resources[type] || 0;
        const actual = Math.min(available, amount);
        nation.resources[type] = available - actual;
        return actual;
    }

    hasResources(nationId, costs) {
        const nation = this.nations[nationId];
        if (!nation) return false;
        for (const [type, amount] of Object.entries(costs)) {
            if ((nation.resources[type] || 0) < amount) return false;
        }
        return true;
    }

    deductResources(nationId, costs) {
        if (!this.hasResources(nationId, costs)) return false;
        for (const [type, amount] of Object.entries(costs)) {
            this.removeResource(nationId, type, amount);
        }
        return true;
    }

    getNation(nationId) {
        return this.nations[nationId] || null;
    }

    getAllNations() {
        return Object.values(this.nations);
    }

    getResources(nationId) {
        const nation = this.nations[nationId];
        return nation ? { ...nation.resources } : null;
    }

    addCitizen(nationId, citizen) {
        const nation = this.nations[nationId];
        if (!nation) return;
        nation.citizens.push(citizen);
        nation.population = nation.citizens.filter(c => c.isAlive).length;
        nation.stats.citizensBorn++;
    }

    removeCitizen(nationId, citizen) {
        const nation = this.nations[nationId];
        if (!nation) return;
        nation.citizens = nation.citizens.filter(c => c !== citizen);
        nation.population = nation.citizens.filter(c => c.isAlive).length;
        nation.stats.citizensDied++;
    }

    addBuilding(nationId, building) {
        const nation = this.nations[nationId];
        if (!nation) return;
        nation.buildings.push(building);
        nation.stats.buildingsBuilt++;
    }

    removeBuilding(nationId, building) {
        const nation = this.nations[nationId];
        if (!nation) return;
        nation.buildings = nation.buildings.filter(b => b !== building);
    }

    addOrder(nationId, order) {
        const nation = this.nations[nationId];
        if (!nation) return;
        nation.orders.push({
            ...order,
            timestamp: Date.now(),
            status: 'pending',
        });
    }

    getAndClearOrders(nationId) {
        const nation = this.nations[nationId];
        if (!nation) return [];
        const orders = nation.orders.filter(o => o.status === 'pending');
        nation.orders = nation.orders.filter(o => o.status !== 'pending');
        return orders;
    }

    getStateDescription(nationId) {
        const nation = this.nations[nationId];
        if (!nation) return '';

        const lines = [
            `Nation: ${nation.name}`,
            `Population: ${nation.population}/${nation.maxPopulation}`,
            `Military Strength: ${nation.militaryStrength}`,
            `Resources:`,
        ];
        for (const [type, amount] of Object.entries(nation.resources)) {
            lines.push(`  ${type}: ${Math.floor(amount)}/${nation.storage[type]}`);
        }
        lines.push(`Buildings: ${nation.buildings.length}`);
        const buildingCounts = {};
        for (const b of nation.buildings) {
            const name = b.config ? b.config.name : 'Unknown';
            buildingCounts[name] = (buildingCounts[name] || 0) + 1;
        }
        for (const [name, count] of Object.entries(buildingCounts)) {
            lines.push(`  ${name}: ${count}`);
        }
        const jobCounts = {};
        for (const c of nation.citizens) {
            if (c.isAlive) {
                jobCounts[c.job] = (jobCounts[c.job] || 0) + 1;
            }
        }
        lines.push(`Citizens by job:`);
        for (const [job, count] of Object.entries(jobCounts)) {
            lines.push(`  ${job}: ${count}`);
        }
        return lines.join('\n');
    }

    canGrow(nationId) {
        const nation = this.nations[nationId];
        if (!nation) return false;
        return nation.population < nation.maxPopulation && nation.resources.food > 30;
    }

    getStorageCapacity(nationId) {
        const nation = this.nations[nationId];
        if (!nation) return {};
        // Silos increase food storage
        let bonus = {};
        for (const b of nation.buildings) {
            if (b.config && b.config.storageBonus) {
                for (const [type, amount] of Object.entries(b.config.storageBonus)) {
                    bonus[type] = (bonus[type] || 0) + amount;
                }
            }
        }
        const cap = {};
        for (const [type, base] of Object.entries(nation.storage)) {
            cap[type] = base + (bonus[type] || 0);
        }
        return cap;
    }
}
