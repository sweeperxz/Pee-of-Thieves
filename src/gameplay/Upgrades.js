// Ship upgrade catalogue (shared between Game logic and UI).
export const UPGRADES = [
  {
    id: 'sails', name: 'Паруса', glyph: '⛵', max: 4,
    costs: [170, 330, 560, 840],
    desc: 'Новые полотнища и такелаж. Корабль быстрее набирает ход и держит его на волне.',
    effect: (lvl) => `Максимальная скорость: <b>+${Math.round(lvl * 11.5)}%</b>${lvl >= 2 ? ' · золотая отделка парусов' : ''}`,
    next: (lvl) => `Скорость <b>+${Math.round((lvl + 1) * 11.5)}%</b>${lvl + 1 >= 2 ? ' · золотая отделка' : ''}`,
  },
  {
    id: 'hull', name: 'Корпус', glyph: '🛡', max: 4,
    costs: [200, 380, 620, 900],
    desc: 'Дубовая обшивка и железные полосы. Больше прочности — меньше страха перед рифами и штормами.',
    effect: (lvl) => `Прочность корпуса: <b>${100 + lvl * 35}</b>${lvl >= 1 ? ' · бронированные борта' : ''}`,
    next: (lvl) => `Прочность корпуса: <b>${100 + (lvl + 1) * 35}</b>${lvl + 1 >= 1 ? ' · бронированные борта' : ''}`,
  },
  {
    id: 'rudder', name: 'Руль', glyph: '☸', max: 4,
    costs: [150, 290, 500, 760],
    desc: 'Усиленный румпель и отполированные петли. Корабль отзывается на штурвал заметно резче.',
    effect: (lvl) => `Скорость поворота: <b>+${lvl * 14}%</b>${lvl >= 1 ? ' · золочёное колесо штурвала' : ''}`,
    next: (lvl) => `Скорость поворота: <b>+${(lvl + 1) * 14}%</b>${lvl + 1 >= 1 ? ' · золочёное колесо' : ''}`,
  },
  {
    id: 'hold', name: 'Трюм', glyph: '💰', max: 4,
    costs: [160, 310, 520, 790],
    desc: 'Раскладные полки и лишние сундуки. Добыча с врагов и контрактов приносит больше золота.',
    effect: (lvl) => `Золота с добычи: <b>+${lvl * 12}%</b>${lvl >= 1 ? ' · дополнительный груз на палубе' : ''}`,
    next: (lvl) => `Золота с добычи: <b>+${(lvl + 1) * 12}%</b>${lvl + 1 >= 1 ? ' · груз на палубе' : ''}`,
  },
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map(u => [u.id, u]));

export function upgradeCost(def, level) {
  if (level >= def.max) return null;
  return def.costs[level];
}

export function repairCost(ship) {
  const missing = Math.max(0, ship.maxHp - ship.hp);
  if (missing < 1) return 0;
  return Math.max(10, Math.ceil(missing * 2));
}
