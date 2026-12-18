import { clamp } from '../core/utils.js';

export const STAGES = ['wake', 'keys', 'tomb', 'final', 'free'];

export const LORD_KEYS = [
  { id: 'rotten', islandId: 'rotten_fort', keyName: 'Ключ Гнили', color: '#9be36b' },
  { id: 'ashen', islandId: 'ashen_peak', keyName: 'Ключ Пепла', color: '#ff9a3c' },
  { id: 'temple', islandId: 'sunken_temple', keyName: 'Ключ Глубин', color: '#4be8d6' },
];

export const STAGE_TITLES = {
  wake: 'Пробуждение',
  keys: 'Три ключа',
  tomb: 'Могила Костяного Когтя',
  final: 'Адмирал',
  free: 'Свободные моря',
};

// Dialogue of the ghost boatswain Bill. Each entry is [speaker, text].
export const BILL_DIALOGUE = {
  intro: [
    ['Дух боцмана Билла', 'Тише, тише, не так резво! Ты здорово хлебнул солёной воды, приятель.'],
    ['Дух боцмана Билла', 'Помнишь «Морскую Швабру»? Славный был корабль. Пока Адмирал Костяной Коготь не пустил его ко дну вместе со всей командой.'],
    ['Дух боцмана Билла', 'Ты — единственный, кого море отпустило обратно. И корабль твой я вытащил со дна, и швабру твою верную перековал в саблю.'],
    ['Дух боцмана Билла', 'Коготь не упокоится, пока жив хоть один из его Владык Костей. Их трое: Капитан Гнилой Зуб на Гнилом Форте, Владыка Уголь на Пепельном Пике и Жрица Топей в Затонувшем Храме.'],
    ['Дух боцмана Билла', 'Убей каждого — и получишь три Ключа Мертвецов. С ними откроешь Могилу на Острове Черепа и вызовешь Адмирала на последний бой.'],
    ['Дух боцмана Билла', 'А до той поры — становись на штурвал, бери контракты на доске и не дай скелетам взять верх. Ветер в спину, капитан!'],
  ],
  keys0: [
    ['Дух боцмана Билла', 'Все три Владыки ещё держат свои ключи. Начни с любого — компас и метка укажут путь.'],
    ['Дух боцмана Билла', 'Паруса слушаются ветра, а не наоборот: держи курс галфиндом, когда ветер в борт, и не иди в крутой бейдевинд.'],
  ],
  keys1: [
    ['Дух боцмана Билла', 'Один ключ у тебя. Чувствуешь, как море заволновалось? Это Коготь заворочался в своей могиле.'],
    ['Дух боцмана Билла', 'Осталось два Владыки. Не забывай чинить корпус у корабельного мастера — Коготь не прощает дыр в обшивке.'],
  ],
  keys2: [
    ['Дух боцмана Билла', 'Два ключа! Ещё один Владыка — и Могила на Острове Черепа откроется перед тобой.'],
    ['Дух боцмана Билла', 'Береги ром, капитан. Он лечит раны лучше любых примочек.'],
  ],
  tomb: [
    ['Дух боцмана Билла', 'Три ключа при тебе. Остров Черепа лежит далеко на севере, за Пепельным Пиком.'],
    ['Дух боцмана Билла', 'Найди огромный каменный череп в центре острова и открой Могилу. Только приготовься: Коготь уже ждёт.'],
  ],
  final: [
    ['Дух боцмана Билла', 'Адмирал Костяной Коготь восстал. Он силён, хитёр и зол — как тысяча штормов.'],
    ['Дух боцмана Билла', 'Уворачивайся от его рывков и ударов по земле, сбивай призванных скелетов и не жалей пороха. Я верю в тебя, капитан!'],
  ],
  free: [
    ['Дух боцмана Билла', 'Ты сделал это! Костяной Коготь повержен, и Проклятые моря наконец вздохнули свободно.'],
    ['Дух боцмана Билла', 'Теперь эти воды твои. Плавай, ищи клады, бери контракты — и пусть ветер всегда будет попутным.'],
  ],
};

// Prologue slides shown before a new game starts (rendered by UI.startPrologue).
export const PROLOGUE = [
  {
    title: 'Последний рассвет «Морской Швабры»',
    html: `<p>Ты был капитаном «Морской Швабры» — латаного-перелатаного, но верного брига, который не боялся ни шторма, ни черта.</p>
      <p>Пока однажды вечером море не почернело, а на горизонте не поднялись алые паруса <b>Адмирала Костяного Когтя</b>.</p>
      <p><em>Залп. Треск мачт. Холодная вода. Тишина.</em></p>`,
  },
  {
    title: 'Пробуждение на Чёрной Отмели',
    html: `<p>Ты открываешь глаза на чёрном песке. Пахнет солью, дымом и почему-то… шваброй.</p>
      <p>В руке — тяжесть: верная швабра, перекованная в абордажную саблю. У самой кромки прибоя, покачиваясь на волнах, стоит твой корабль. Целый. Будто и не тонул.</p>
      <p><em>Но команды нет. И берег не пуст: на площади тебя кто-то ждёт.</em></p>`,
  },
  {
    title: 'Дух боцмана Билла',
    html: `<p>Призрачный боцман в треуголке усмехается в солёные усы: «Долго же ты спал, капитан! Корабль я вытащил со дна, а вот Коготь так и сидит в своей могиле».</p>
      <p>«Пока живы его <b>Владыки Костей</b>, Адмирал не уйдёт на покой. Но у каждого Владыки есть <b>Ключ Мертвецов</b>».</p>
      <p><em>Найди Билла на площади Чёрной Отмели и выслушай его до конца.</em></p>`,
  },
  {
    title: 'Три Владыки Костей',
    html: `<p><b>Капитан Гнилой Зуб</b> гниёт на Гнилом Форте. <b>Владыка Уголь</b> куёт проклятия на Пепельном Пике. <b>Жрица Топей</b> поёт в Затонувшем Храме.</p>
      <p>Одолей всех троих и забери их ключи. По пути бери контракты на доске Морского совета, копи золото, чини корпус и улучшай корабль у верфи.</p>
      <p><em>Совет: ветер в борт — самый быстрый ход. При встречном ветре паруса бесполезны — меняй галс.</em></p>`,
  },
  {
    title: 'Могила на Острове Черепа',
    html: `<p>Когда три Ключа Мертвецов окажутся у тебя, путь укажет на север — к <b>Острову Черепа</b>, где в каменном черепе ждёт Могила Костяного Когтя.</p>
      <p>Открой её, и Адмирал восстанет для последнего боя. Победишь — и Проклятые моря наконец вздохнут свободно.</p>
      <p><b>Ветер в спину, капитан! «Морская Швабра» уже ждёт у пирса.</b></p>`,
  },
];

export class Story {
  constructor(game, state) {
    this.game = game;
    this.state = state;
    this.s = state.story;
    this.world = game.world;
    if (!STAGES.includes(this.s.stage)) this.s.stage = 'wake';
    if (!this.s.keys) this.s.keys = { rotten: false, ashen: false, temple: false };
    if (!this.s.bossesDefeated) this.s.bossesDefeated = {};
    // legacy compat: if keys exist but stage still wake/keys, sync
    for (const k of LORD_KEYS) if (this.s.keys[k.id]) this.s.bossesDefeated[k.id] = true;
  }

  get stage() { return this.s.stage; }
  setStage(st) {
    if (!STAGES.includes(st)) return;
    if (this.s.stage === st) return;
    this.s.stage = st;
    this.game.onStoryStageChanged?.(st);
  }

  keysCount() {
    return LORD_KEYS.reduce((n, k) => n + (this.s.keys[k.id] ? 1 : 0), 0);
  }
  allKeys() { return LORD_KEYS.every(k => this.s.keys[k.id]); }
  hasKey(id) { return !!this.s.keys[id]; }

  isBossDefeated(bossId) { return !!this.s.bossesDefeated[bossId]; }

  // The next lord the player should hunt (nearest not-yet-defeated)
  nextLord(playerPos) {
    const alive = LORD_KEYS.filter(k => !this.s.keys[k.id]);
    if (!alive.length) return null;
    let best = alive[0], bd = Infinity;
    for (const k of alive) {
      const isl = this.world.getIslandById(k.islandId);
      if (!isl) continue;
      const d = playerPos ? Math.hypot(isl.cx - playerPos.x, isl.cz - playerPos.z) : 0;
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  tombPosition() {
    const isl = this.world.getIslandById('skull_island');
    const tp = isl?.arenaGroup?.userData?.tombPos;
    if (tp) return { x: tp.x, y: tp.y + 1.2, z: tp.z };
    if (isl?.arena) return { x: isl.arena.x, y: isl.arena.y + 1, z: isl.arena.z };
    return null;
  }

  // Current story objective, used by HUD tracker + beacon
  objective(playerPos) {
    const stage = this.s.stage;
    if (stage === 'wake') {
      const isl = this.world.getIslandById('black_sand');
      return {
        stage, title: 'Пробуждение', text: 'Поговорите с Духом боцмана Биллом на Чёрной Отмели',
        short: 'Дух боцмана Билла', pos: { x: isl.hub.ghost.x, y: isl.hub.ghost.y + 1.8, z: isl.hub.ghost.z },
        islandId: 'black_sand', color: '#6fe8dc', icon: '👻',
      };
    }
    if (stage === 'keys') {
      const lord = this.nextLord(playerPos);
      const n = this.keysCount();
      if (!lord) return null;
      const isl = this.world.getIslandById(lord.islandId);
      const arena = isl.arena;
      return {
        stage, title: 'Три ключа', text: `Добудьте Ключи Мертвецов (${n}/3). Цель: ${isl.name}`,
        short: `Владыка: ${isl.boss.name}`, pos: { x: arena.x, y: arena.y + 2, z: arena.z },
        islandId: isl.id, color: lord.color, icon: '🗝', bossName: isl.boss.name, keyName: lord.keyName,
      };
    }
    if (stage === 'tomb') {
      const tp = this.tombPosition();
      const isl = this.world.getIslandById('skull_island');
      return {
        stage, title: 'Могила Костяного Когтя', text: 'Откройте Могилу на Острове Черепа (удерживайте E)',
        short: 'Могила на Острове Черепа', pos: tp, islandId: 'skull_island', color: '#ff6a4a', icon: '💀',
      };
    }
    if (stage === 'final') {
      const isl = this.world.getIslandById('skull_island');
      const arena = isl.arena;
      return {
        stage, title: 'Адмирал', text: 'Одолейте Адмирала Костяного Когтя',
        short: 'Адмирал Костяной Коготь', pos: { x: arena.x, y: arena.y + 2, z: arena.z },
        islandId: 'skull_island', color: '#ff3b30', icon: '☠', bossName: isl.boss.name,
      };
    }
    return {
      stage, title: 'Свободные моря', text: 'Вы свободны. Исследуйте Проклятые моря и берите контракты',
      short: 'Свободные моря', pos: null, islandId: null, color: '#ffd166', icon: '🧭',
    };
  }

  // ---------------------------------------------------------------------------
  // Ghost boatswain
  // ---------------------------------------------------------------------------
  billLines() {
    if (!this.s.billMet) return { id: 'intro', lines: BILL_DIALOGUE.intro, first: true };
    const st = this.s.stage;
    if (st === 'wake') return { id: 'intro', lines: BILL_DIALOGUE.intro, first: true };
    if (st === 'keys') {
      const n = this.keysCount();
      return { id: 'keys' + n, lines: BILL_DIALOGUE['keys' + clamp(n, 0, 2)], first: false };
    }
    if (st === 'tomb') return { id: 'tomb', lines: BILL_DIALOGUE.tomb, first: false };
    if (st === 'final') return { id: 'final', lines: BILL_DIALOGUE.final, first: false };
    return { id: 'free', lines: BILL_DIALOGUE.free, first: false };
  }

  onBillTalkFinished(first) {
    if (first && this.s.stage === 'wake') {
      this.s.billMet = true;
      this.setStage('keys');
      this.game.audio?.play('questBig');
      this.game.ui?.banner('Новая глава', 'Три ключа', { icon: '🗝' });
    }
  }

  // ---------------------------------------------------------------------------
  // Bosses & keys
  // ---------------------------------------------------------------------------
  onBossDefeated(bossId, islandId) {
    this.s.bossesDefeated[bossId] = true;
    if (bossId === 'final') {
      if (this.s.stage !== 'free') this.setStage('free');
      this.s.endingSeen = true;
      return { final: true, key: false, allKeys: this.allKeys() };
    }
    const lord = LORD_KEYS.find(k => k.id === bossId);
    if (lord) {
      this.s.keys[bossId] = true;
      if (this.s.stage === 'keys' && this.allKeys()) {
        this.s.stage = 'tomb'; // don't fire generic event twice; Game shows special banner
        this.game.onStoryStageChanged?.('tomb', { fromBoss: true });
      }
      return { final: false, key: true, keyName: lord.keyName, allKeys: this.allKeys() };
    }
    return { final: false, key: false, allKeys: this.allKeys() };
  }

  canOpenTomb() { return this.s.stage === 'tomb'; }

  openTomb() {
    if (this.s.stage !== 'tomb') return false;
    this.setStage('final');
    return true;
  }
}
