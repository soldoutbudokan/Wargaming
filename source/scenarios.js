window.BATTLES = [
  {
    id: 'cannae', name: 'Cannae', era: '216 BCE · ANCIENT WORLD', date: '2 August 216 BCE',
    location: 'Apulia, southern Italy', commander: 'Hannibal Barca', friendly: 'Carthage', enemy: 'Rome', ratio: 0.4,
    war: 'THE SECOND PUNIC WAR', mapTitle: 'The fields of Cannae', motif: 'I',
    summary: 'An outnumbered army. A famous encirclement.',
    briefing: 'Hold the center. Beat the Roman horse on both wings, then bring your cavalry round onto the rear of the legions.',
    objective: 'Break the Roman army. Their triarii carry the general: rout them and Rome wavers.',
    history: 'Hannibal faced a larger Roman army. His double envelopment became one of history’s best-known encirclements.',
    context: 'Rome brought a large army to confront Hannibal in southern Italy. As Roman infantry pressed into his center, Carthaginian troops attacked the exposed flanks and cavalry closed from behind.',
    tactic: 'Hannibal’s center gave ground while infantry on the wings attacked the Roman flanks. His victorious cavalry then struck the rear. In this scenario, try holding your infantry while moving cavalry around the edges.',
    source: 'https://www.worldhistory.org/Battle_of_Cannae/', sourceName: 'World History Encyclopedia',
    // The same battle from the other army's side.
    reverse: {
      commander: 'The consuls Varro and Paullus',
      briefing: 'You have the numbers; Hannibal has the horsemen. Break his thin center quickly, keep your second line ready to face outward, and do not let his cavalry reach the rear of the legions.',
      objective: 'Break the Carthaginian army. Their general stands with the reserve behind the center: rout it and Carthage wavers.',
      tactic: 'The Roman plan was to smash through the Carthaginian center by weight of numbers. It nearly worked, but the legions pushed into a pocket and were struck on both flanks and from behind. Guard your flanks with the second line while the front line does the breaking.'
    }
  },
  {
    id: 'hastings', name: 'Hastings', era: '1066 · MEDIEVAL WORLD', date: '14 October 1066',
    location: 'Battle, East Sussex, England', commander: 'William of Normandy', friendly: 'Normans', enemy: 'English', ratio: 0.5,
    war: 'THE NORMAN CONQUEST', mapTitle: 'Below the English ridge', motif: 'II',
    summary: 'A shield wall. A crown in the balance.',
    briefing: 'A shield wall on a ridge will not break head-on. Wear it down with arrows, mass against one end of the line, and send knights round the flank.',
    objective: 'Break the English army. Taking Senlac ridge shakes every man on it; the fyrd may chase troops that fall back.',
    history: 'Harold’s army held a defensive position on the ridge. William’s forces won after repeated attacks broke the English line.',
    context: 'William crossed the Channel to claim England’s crown. Harold’s army held a strong defensive position, forcing the invaders into repeated attacks before the English line broke.',
    tactic: 'Norman withdrawals drew English soldiers from their defensive positions, exposing them to counterattacks. Historians debate how deliberately the retreats were planned. Use your ranged troops and cavalry together to pressure the line.',
    source: 'https://historicengland.org.uk/listing/the-list/list-entry/1000013', sourceName: 'Historic England',
    reverse: {
      commander: 'Harold Godwinson',
      briefing: 'Hold the ridge. Keep the shield wall shut and do not chase men who fall back. The Norman knights will try both ends of the line: turn your reserves to guard the flanks.',
      objective: 'Break the Norman army, or still hold Senlac ridge when the day ends. Lose the ridge and every man on it wavers.',
      tactic: 'Harold’s shield wall held for most of the day. It broke after parts of the line left the ridge to chase retreating Normans and were cut off. Keep your formations in place, and use the reserve only to close a gap or guard an open flank.'
    }
  },
  {
    id: 'austerlitz', name: 'Austerlitz', era: '1805 · AGE OF EMPIRES', date: '2 December 1805',
    location: 'Near Slavkov u Brna, Czechia', commander: 'Napoleon Bonaparte', friendly: 'France', enemy: 'Allies', ratio: 0.48,
    war: 'THE WAR OF THE THIRD COALITION', mapTitle: 'The Pratzen Heights', motif: 'III',
    summary: 'A winter morning. A decisive counterattack.',
    briefing: 'Hold your right against the Allied columns. When the fog lifts, strike the Pratzen Heights and split their center. Keep the Guard in reserve.',
    objective: 'Break the Allied army. Taking the Pratzen Heights shakes them. Morning fog shortens every musket and gun.',
    history: 'Napoleon drew the Allies toward his right, then attacked the Pratzen Heights and split their center.',
    context: 'Napoleon faced a combined Russian and Austrian army. As Allied columns moved against the French right, French troops attacked the Pratzen Heights and broke through the center.',
    tactic: 'Timing shaped the attack on the Pratzen Heights: French troops struck after Allied columns descended toward the southern villages. Keep a reserve ready to exploit an opening in the center. Musket volleys and artillery need clear firing lanes; keep your infantry ready to protect the guns.',
    source: 'https://www.napoleon.org/en/magazine/places/austerlitz-2/', sourceName: 'Fondation Napoléon',
    reverse: {
      commander: 'Kutuzov and the two emperors',
      briefing: 'Your columns are marching on the French right. Break it before the fog lifts, but do not strip the Pratzen Heights: Napoleon is waiting to strike your center. Keep the Guard close.',
      objective: 'Break the French army. You hold the Pratzen Heights; losing them shakes your whole army. Morning fog shortens every musket and gun.',
      tactic: 'The Allied plan sent most of the army against the French right and left the center thin. French troops came out of the fog onto the Pratzen Heights and cut the army in two. Press the attack on the right, but keep enough on the heights to hold them.'
    }
  }
];

// The scenario as seen by the army in command: side 0 is the first army above, side 1 the other.
window.battleFor = function (battle, side) {
  if (!side) return {...battle, side: 0};
  return {...battle, ...(battle.reverse || {}), side: 1, friendly: battle.enemy, enemy: battle.friendly};
};
