/**
 * Local game store — replaces Base44 entity CRUD for development.
 * 
 * This module provides a localStorage-backed store for game sessions and shots.
 * In Phase 4, this will be replaced with Soroban contract state.
 * 
 * API mirrors what the pages expect:
 *   gameStore.sessions.list()
 *   gameStore.sessions.create(data)
 *   gameStore.sessions.update(id, data)
 *   gameStore.sessions.filter({ session_id })
 *   gameStore.shots.create(data)
 *   gameStore.shots.filter({ session_id })
 *   gameStore.shots.list()
 */

const SESSIONS_KEY = 'pf_sessions';
const SHOTS_KEY = 'pf_shots';

function load(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
}

function save(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}

function generateId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const gameStore = {
  sessions: {
    list(sortField = '-created_date', limit = 20) {
      const items = load(SESSIONS_KEY);
      // Sort by created_date descending
      items.sort((a, b) => new Date(b.created_date) - new Date(a.created_date));
      return items.slice(0, limit);
    },

    create(data) {
      const items = load(SESSIONS_KEY);
      const item = {
        ...data,
        id: generateId(),
        created_date: new Date().toISOString(),
      };
      items.push(item);
      save(SESSIONS_KEY, items);
      return item;
    },

    update(id, data) {
      const items = load(SESSIONS_KEY);
      const idx = items.findIndex(i => i.id === id);
      if (idx >= 0) {
        items[idx] = { ...items[idx], ...data };
        save(SESSIONS_KEY, items);
        return items[idx];
      }
      return null;
    },

    filter(criteria) {
      const items = load(SESSIONS_KEY);
      return items.filter(item => {
        return Object.entries(criteria).every(([key, val]) => item[key] === val);
      });
    },

    get(id) {
      const items = load(SESSIONS_KEY);
      return items.find(i => i.id === id) || null;
    },
  },

  shots: {
    list(sortField = '-created_date', limit = 50) {
      const items = load(SHOTS_KEY);
      items.sort((a, b) => new Date(b.created_date) - new Date(a.created_date));
      return items.slice(0, limit);
    },

    create(data) {
      const items = load(SHOTS_KEY);
      const item = {
        ...data,
        id: generateId(),
        created_date: new Date().toISOString(),
      };
      items.push(item);
      save(SHOTS_KEY, items);
      return item;
    },

    filter(criteria) {
      const items = load(SHOTS_KEY);
      return items.filter(item => {
        return Object.entries(criteria).every(([key, val]) => item[key] === val);
      });
    },
  },

  /** Clear all game data (useful for dev) */
  clear() {
    localStorage.removeItem(SESSIONS_KEY);
    localStorage.removeItem(SHOTS_KEY);
  },
};
