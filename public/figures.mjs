// The animated smith and the claw crane. All motion lives in dashboard.css.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function part(className, ...children) {
  const node = document.createElement('i');
  node.className = className;
  node.append(...children);
  return node;
}

const logos = {claude: '/claude.svg', glm: '/glm.svg'};
/** A smith at an anvil. kind is 'codex', 'claude' or 'glm'; sleeping smiths wait for capacity. */
/** A worker figure: a smith at the anvil while building, or an inspector with a magnifying glass while reviewing. */
export function smith(kind, size, {sleep = false, delay = 0, review = false} = {}) {
  const root = document.createElement('span');
  root.className = 'smith ' + kind + (sleep ? ' sleep' : '') + (review ? ' review' : '');
  root.setAttribute('aria-hidden', 'true');
  root.style.setProperty('--u', String(size / 48));
  root.style.setProperty('--delay', delay + 's');
  const logo = document.createElement('img');
  logo.src = logos[kind] || '/codex.svg';
  logo.alt = '';
  const sparks = [[-10, -16], [8, -20], [16, -10], [-4, -22], [14, -2]].map(([x, y]) => {
    const spark = part('spark');
    spark.style.setProperty('--sx', x * size / 48 + 'px');
    spark.style.setProperty('--sy', y * size / 48 + 'px');
    return spark;
  });
  root.append(
    part('shadow'),
    part('anvil', part('anvil-foot'), part('anvil-top'), part('work')),
    part('flash'),
    ...sparks,
    part('body', part('leg'), part('leg'), part('tunic', part('belt'), part('buckle')), part('head', logo),
      part('arm', part('forearm'), part('handle'), part('hammer')), part('rest')),
    part('glass', part('grip'), part('lens')),
    part('z', 'z'), part('z', 'z')
  );
  return root;
}


/**
 * Drives the crane on the rail. Moves run one at a time; each takes about 4.3s.
 * hooks.lift(key) hides the card in its old column; hooks.drop(key) reveals it in the new one.
 * hooks.where(key, 'from' | 'to') returns the card's live {x, y} (top centre, viewport pixels), so the
 * claw goes to the real card and the real slot, even after the columns reflowed.
 */
export function crane(element, hooks) {
  const queue = [];
  let busy = false;
  const carried = element.querySelector('#carried');
  const lane = element.parentElement;
  let spot = {x: 0, depth: 14};
  function aim(key, where) {
    const at = hooks.where(key, where);
    const box = lane.getBoundingClientRect();
    if (!at || !box.width) return spot;
    // The claw head hangs 18px under the trolley; stop it just above the card's top edge.
    spot = {x: at.x - box.left, depth: Math.max(14, Math.min(at.y - box.top - 26, 900))};
    return spot;
  }
  function set({x, drop, open, moving, carry}) {
    if (x !== undefined) element.style.setProperty('--x', x + 'px');
    if (drop !== undefined) element.style.setProperty('--drop', drop + 'px');
    element.classList.toggle('open', Boolean(open));
    element.classList.toggle('moving', Boolean(moving));
    element.classList.toggle('carrying', Boolean(carry));
  }
  function run() {
    if (busy || !queue.length) return;
    const move = queue.shift();
    if (reduced() || document.visibilityState === 'hidden') {
      hooks.lift(move.key);
      hooks.drop(move.key);
      return run();
    }
    busy = true;
    carried.querySelector('b').textContent = move.id || '';
    carried.querySelector('span').textContent = move.title || '';
    // Every step measures when it runs, so columns that reflowed in between are still hit.
    const steps = [
      [0, () => ({x: aim(move.key, 'from').x, drop: 14, moving: true})],
      [900, () => ({x: aim(move.key, 'from').x, drop: 14, open: true})],
      [1150, () => ({x: spot.x, drop: aim(move.key, 'from').depth, open: true})],
      [1600, () => ({x: spot.x, drop: spot.depth, carry: true}), () => hooks.lift(move.key)],
      [1850, () => ({x: spot.x, drop: 14, carry: true})],
      [2250, () => ({x: aim(move.key, 'to').x, drop: 14, carry: true, moving: true})],
      [3150, () => ({x: aim(move.key, 'to').x, drop: spot.depth, carry: true})],
      [3600, () => ({x: spot.x, drop: spot.depth, open: true}), () => hooks.drop(move.key)],
      [3850, () => ({x: spot.x, drop: 14, open: true})],
      [4200, () => ({x: spot.x, drop: 14})]
    ];
    for (const [at, state, effect] of steps) setTimeout(() => { set(state()); effect?.(); }, at);
    setTimeout(() => { busy = false; run(); }, 4300);
  }
  return {
    get busy() { return busy || queue.length > 0; },
    move(entry) {
      if (queue.length >= 4) {
        hooks.lift(entry.key);
        hooks.drop(entry.key);
        return;
      }
      queue.push(entry);
      run();
    }
  };
}
