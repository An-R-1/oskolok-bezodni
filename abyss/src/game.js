// Спільний стан гри, до якого звертаються всі модулі.
export const game = {
  profile: null,
  scene: null, camera: null, renderer: null,
  world: null, player: null,
  enemies: [], projectiles: [], pickups: [], interacts: [], swappables: [], hazards: [], props: [],
  time: 0,
  area: 'over', depth: 0,
  paused: true, running: false,
  ui: null, fx: null,
  stats: null,
  run: { kills: 0, startedAt: 0 },
};

export function addInteract(o) {
  // o: {pos: Vector3, r, label, act(), enabled?(), obj?}
  game.interacts.push(o);
  return o;
}
export function removeInteract(o) {
  const i = game.interacts.indexOf(o);
  if (i >= 0) game.interacts.splice(i, 1);
}
export const notify = (text, kind) => game.ui && game.ui.toast(text, kind);
