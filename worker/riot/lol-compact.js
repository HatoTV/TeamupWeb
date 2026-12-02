// Compact form of a match-v5 MatchDto: only what the profile page shows (the raw JSON is never stored).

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
    })),
    players: info.participants.map((p) => ({
      puuid: String(p.puuid ?? ''),
      name: String(p.riotIdGameName ?? ''),
      tag: String(p.riotIdTagline ?? ''),
      team: n(p.teamId),
      champ: n(p.championId),
      level: n(p.champLevel),
      role: String(p.teamPosition || p.individualPosition || ''),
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
