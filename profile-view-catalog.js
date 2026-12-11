// Pure presentation rules; no sessions, storage, or grants.
export const profileCatalogVersion = 2;
export const profileAchievementCatalog = Object.freeze(
  [
    {id:'free-first-activity', mode:'free', status:'pending-authority'},
    {id:'free-bottle-streak', mode:'free', status:'pending-authority'},
    {id:'free-wall-tennis-streak', mode:'free', status:'pending-authority'},
    {id:'hunt-team-repair', mode:'hunt', status:'test-active'},
    {id:'chaos-panelist', mode:'chaos', status:'test-active'},
    {id:'chaos-round-winner', mode:'chaos', status:'test-active'},
    {id:'chaos-relay-anchor', mode:'chaos', status:'test-active'},
    {id:'seek-inspection-win', mode:'seek', status:'test-active'},
    {id:'seek-hider-escape', mode:'seek', status:'pending-authority'},
    {id:'operators-accepted-clip', mode:'operators', status:'test-active'},
    {id:'operators-team-screening', mode:'operators', status:'pending-authority'},
  ].map(Object.freeze),
);

export const profileEntitlementCatalog = Object.freeze([
  Object.freeze({id:'cosmetic.operators-tape-seal', kind:'cosmetic', achievement:'operators-accepted-clip'}),
  Object.freeze({id:'cosmetic.seek-track-pin', kind:'cosmetic', achievement:'seek-inspection-win'}),
  Object.freeze({id:'cosmetic.hunt-technician', kind:'cosmetic', achievement:'hunt-team-repair'}),
  Object.freeze({id:'emote.chaos-signal', kind:'emote', achievement:'chaos-round-winner'}),
  Object.freeze({id:'cosmetic.chaos-relay-mark', kind:'cosmetic', achievement:'chaos-relay-anchor'}),
]);

const xpPerLevel=30, maxLevel=10;
const qualificationModes=Object.freeze(['chaos','hunt','seek','operators']);
export function profileLevelProgress(xp) {
  if(!Number.isSafeInteger(xp)||xp<0) return undefined;
  const level=Math.min(maxLevel,1+Math.floor(xp/xpPerLevel));
  const nextLevelAtXp=level===maxLevel?null:level*xpPerLevel;
  return {level,levelProgress:{levelStartXp:(level-1)*xpPerLevel,nextLevelAtXp,
    xpToNextLevel:nextLevelAtXp===null?0:nextLevelAtXp-xp}};
}

const relay=score=>score.relayRounds>=2&&score.relayClears>=3;
const qualifies=(score,mode)=>mode==='chaos'?score.wins>0
  :mode==='operators'?score.operators?.rounds>0:score[mode]?.wins>0;
const titleRules=[
  ['chaos-panelist',['chaos'],score=>score.eligibleRounds>0],
  ['chaos-winner',['chaos'],score=>score.wins>0],
  ['chaos-veteran',['chaos'],score=>score.wins>=3],
  ['chaos-relay-anchor',['chaos'],relay],
  ['hunt-technician',['hunt'],score=>qualifies(score,'hunt')],
  ['seek-tracker',['seek'],score=>qualifies(score,'seek')],
  ['operators-field-recorder',['operators'],score=>qualifies(score,'operators')],
  ['night-school-veteran',qualificationModes,score=>qualificationModes.every(mode=>qualifies(score,mode))],
];
export const profileTitleCatalog=Object.freeze(titleRules.map(([id,modes])=>Object.freeze({id,modes:Object.freeze(modes)})));

export function deriveTestProfileRewards(score) {
  const achievements=[
    ...(score.eligibleRounds?['chaos-panelist']:[]),
    ...(score.wins?['chaos-round-winner']:[]),
    ...(relay(score)?['chaos-relay-anchor']:[]),
    ...(score.hunt?.wins?['hunt-team-repair']:[]),
    ...(score.seek?.wins?['seek-inspection-win']:[]),
    ...(score.operators?.rounds?['operators-accepted-clip']:[]),
  ];
  return {achievements,
    unlockedTitles:titleRules.filter(([, ,earned])=>earned(score)).map(([id])=>id),
    entitlementIds:profileEntitlementCatalog.filter(item=>achievements.includes(item.achievement)).map(item=>item.id),
  };
}
