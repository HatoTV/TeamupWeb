// Compact form of a match-v5 MatchDto: only what the profile page shows (the raw JSON is never stored).
// Format `cv` 2 adds what the Progression tab needs (participantId, raw teamPosition, building damage, control
// wards placed, wards killed, epic objectives per team); a stored v1 match is fetched again once (loadMatch).

/** Version of the compact format. */
export const COMPACT_VERSION = 2;
const EPIC = ['dragon', 'baron', 'riftHerald', 'horde', 'atakhan'];

/** Epic objectives taken by a team (types present in the DTO only), or undefined without objectives. */
function epicOf(t) {
  const o = t.objectives;
  if (!o) return undefined;
  const present = EPIC.filter((k) => o[k] && typeof o[k].kills === 'number');
  return present.length ? present.reduce((s, k) => s + o[k].kills, 0) : undefined;
}

/** A number, or undefined when Riot did not send the field (the stat is then ignored for this game). */
const opt = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function runesOf(p) {
  const styles = p.perks?.styles ?? [];
  const primary = styles.find((s) => s.description === 'primaryStyle') ?? styles[0];
  const sub = styles.find((s) => s.description === 'subStyle') ?? styles[1];
  const shards = p.perks?.statPerks ?? {};
  return {
    primary: n(primary?.style),
    sub: n(sub?.style),
    perks: [...(primary?.selections ?? []), ...(sub?.selections ?? [])].map((s) => n(s.perk)),
    shards: [n(shards.offense), n(shards.flex), n(shards.defense)],
  };
}

/** Compact match, or null when the DTO lacks the expected shape (logged by the caller, then ignored). */
export function compactLolMatch(dto) {
  const info = dto?.info;
  if (!info || !Array.isArray(info.participants) || !dto.metadata?.matchId) return null;
  const remake = info.participants.some((p) => p.gameEndedInEarlySurrender);
  return {
    cv: COMPACT_VERSION,
    id: dto.metadata.matchId,
    queue: n(info.queueId),
    start: n(info.gameStartTimestamp || info.gameCreation),
    duration: n(info.gameDuration),
    version: String(info.gameVersion ?? '')
      .split('.')
      .slice(0, 2)
      .join('.'),
    remake,
    teams: (info.teams ?? []).map((t) => ({
      id: n(t.teamId),
      win: !!t.win,
      kills: n(t.objectives?.champion?.kills),
      towers: n(t.objectives?.tower?.kills),
      dragons: n(t.objectives?.dragon?.kills),
      barons: n(t.objectives?.baron?.kills),
      epic: epicOf(t),
    })),
    players: info.participants.map((p) => ({
      puuid: String(p.puuid ?? ''),
      pid: n(p.participantId),
      name: String(p.riotIdGameName ?? ''),
      tag: String(p.riotIdTagline ?? ''),
      team: n(p.teamId),
      champ: n(p.championId),
      level: n(p.champLevel),
      role: String(p.teamPosition || p.individualPosition || ''),
      pos: String(p.teamPosition ?? ''),
      spells: [n(p.summoner1Id), n(p.summoner2Id)],
      runes: runesOf(p),
      k: n(p.kills),
      d: n(p.deaths),
      a: n(p.assists),
      cs: n(p.totalMinionsKilled) + n(p.neutralMinionsKilled),
      gold: n(p.goldEarned),
      dmg: n(p.totalDamageDealtToChampions),
      taken: n(p.totalDamageTaken),
      vision: n(p.visionScore),
      wards: n(p.wardsPlaced),
      pinks: n(p.visionWardsBoughtInGame),
      obj: n(p.damageDealtToObjectives),
      bld: opt(p.damageDealtToBuildings),
      cw: opt(p.detectorWardsPlaced),
      wk: opt(p.wardsKilled),
      items: [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5].map(n),
      trinket: n(p.item6),
      multi: n(p.largestMultiKill),
      firstBlood: !!p.firstBloodKill,
      win: !!p.win,
    })),
  };
}

/**
 * Row of the profile owner kept with the match for the season statistics (R2 custom metadata, under 2 kB):
 * queue, start, duration, version, champion, role, result, k/d/a, cs, damage, vision, gold, team kills, objectives.
 */
export function ownerRow(match, puuid) {
  const p = match.players.find((x) => x.puuid === puuid);
  if (!p) return null;
  const teamKills = match.players.filter((x) => x.team === p.team).reduce((s, x) => s + x.k, 0);
  return {
    id: match.id,
    q: match.queue,
    t: match.start,
    dur: match.duration,
    v: match.version,
    c: p.champ,
    r: p.role,
    w: match.remake ? 2 : p.win ? 1 : 0,
    k: p.k,
    d: p.d,
    a: p.a,
    cs: p.cs,
    dmg: p.dmg,
    vis: p.vision,
    gold: p.gold,
    tk: teamKills,
    obj: p.obj,
  };
}
