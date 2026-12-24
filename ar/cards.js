// One entry per collectable card. Positions are metres on the 1.8 m bot in its rest pose.
export const CARDS = {
  delta: {
    name: 'Delta Bot', number: 1, color: 0x35d6ff,
    model: 'delta-bot.glb', usdz: 'delta-bot.usdz', target: 'cards.mind', index: 0, art: 'card-delta.jpg',
    core: [0, 1.265, .2], muzzle: [-.25, 1.6, .34],
    idle: 'Delta_Idle', charge: 'Delta_Guard', release: 'Delta_CalderaBreak', cannon: 'Delta_Cannon',
    // Each strike names the bone that lands it and when, in seconds.
    strikes: [['Delta_Punch', 'hand_R', .28], ['Delta_Kick', 'foot_R', .42], ['Delta_Hook', 'hand_L', .34], ['Delta_DropKick', 'foot_R', .5]],
  },
  // Tiger, Eagle, Scorpion and Rhino go here once their models exist. `index` is the card's position in cards.mind.
};
export const pickCard = () => CARDS[new URLSearchParams(location.search).get('card')] || CARDS.delta;
