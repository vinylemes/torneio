export type Phase = "groups" | "quarterfinals" | "semifinals" | "final" | "complete";
export type KnockoutStage = "quarterfinals" | "semifinals" | "final";

export type Player = {
  id: string;
  name: string;
};

export type Station = {
  id: string;
  name: string;
  games: string[];
};

export type StationChoice = {
  stationId: string;
  game: string;
};

export type Match = {
  id: string;
  round: number;
  homeId: string;
  awayId: string;
  stationId: string;
  game: string;
  homeScore: number | null;
  awayScore: number | null;
};

export type Standing = {
  playerId: string;
  position: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
};

export type KnockoutLeg = {
  id: string;
  label: string;
  hostSeed: "higher" | "lower" | "assigned";
  stationId: string;
  game: string;
  homeScore: number | null;
  awayScore: number | null;
};

export type KnockoutTie = {
  id: string;
  stage: KnockoutStage;
  label: string;
  higherSeedId: string;
  lowerSeedId: string;
  playerAId: string;
  playerBId: string;
  choices: Record<string, StationChoice | null>;
  legs: KnockoutLeg[];
  penaltyWinnerId: string | null;
  winnerId: string | null;
};

export type TournamentState = {
  phase: Phase;
  players: Player[];
  stations: Station[];
  drawSeed: string | null;
  groupMatches: Match[];
  knockout: {
    quarterfinals: KnockoutTie[];
    semifinals: KnockoutTie[];
    final: KnockoutTie[];
  };
  createdAt: string;
  updatedAt: string;
};

export const STORAGE_KEY = "torneio-futebol-poc:v1";

export const PLAYERS: Player[] = [
  { id: "vinicius", name: "Vinicius" },
  { id: "jair-neto", name: "Jair Neto" },
  { id: "breno", name: "Breno" },
  { id: "alysson", name: "Alysson" },
  { id: "diego", name: "Diego" },
  { id: "guilherme", name: "Guilherme" },
  { id: "joao", name: "João" },
  { id: "cairo", name: "Cairo" }
];

export const STATIONS: Station[] = [
  { id: "ps5", name: "PS5", games: ["FC26", "PES2021"] },
  { id: "ps3", name: "PS3", games: ["FIFA 13", "PES2014"] },
  { id: "ps2", name: "PS2", games: ["FIFA PS2", "PES PS2"] },
  { id: "ps1", name: "PS1", games: ["Winning Eleven"] }
];

const now = () => new Date().toISOString();

export function createInitialState(): TournamentState {
  const timestamp = now();

  return {
    phase: "groups",
    players: PLAYERS,
    stations: STATIONS,
    drawSeed: null,
    groupMatches: [],
    knockout: {
      quarterfinals: [],
      semifinals: [],
      final: []
    },
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

export function withUpdatedAt(state: TournamentState): TournamentState {
  return {
    ...state,
    updatedAt: now()
  };
}

export function playerName(players: Player[], playerId: string): string {
  return players.find((player) => player.id === playerId)?.name ?? playerId;
}

export function stationName(stations: Station[], stationId: string): string {
  return stations.find((station) => station.id === stationId)?.name ?? stationId;
}

export function getStation(stations: Station[], stationId: string): Station | undefined {
  return stations.find((station) => station.id === stationId);
}

function seededHash(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function createDrawSeed(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random()}`;
}

function seededRandom(seed: string): () => number {
  let value = seededHash(seed) || 1;
  return () => {
    value = Math.imul(value ^ (value >>> 15), 1 | value);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithSeed<T>(items: T[], seed: string): T[] {
  const random = seededRandom(seed);
  const shuffled = items.slice();

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }

  return shuffled;
}

function rotate<T>(items: T[], amount: number): T[] {
  return items.map((_, index) => items[(index + amount) % items.length]);
}

function pickGame(station: Station, seed: string): string {
  return station.games[seededHash(seed) % station.games.length];
}

function usagePenalty(
  usage: Record<string, Record<string, number>>,
  playerAId: string,
  playerBId: string,
  stationId: string
): number {
  return usage[playerAId][stationId] + usage[playerBId][stationId];
}

export function generateGroupMatches(
  players = PLAYERS,
  stations = STATIONS,
  drawSeed = "default"
): Match[] {
  const shuffledPlayers = shuffleWithSeed(players, `${drawSeed}:players`);
  const fixed = shuffledPlayers[0];
  let rotating = shuffledPlayers.slice(1);
  const usage: Record<string, Record<string, number>> = Object.fromEntries(
    players.map((player) => [
      player.id,
      Object.fromEntries(stations.map((station) => [station.id, 0]))
    ])
  );
  const matches: Match[] = [];

  for (let round = 1; round <= players.length - 1; round += 1) {
    const roundPlayers = [fixed, ...rotating];
    const pairs: Array<[Player, Player]> = [];

    for (let index = 0; index < players.length / 2; index += 1) {
      const home = roundPlayers[index];
      const away = roundPlayers[players.length - 1 - index];
      pairs.push(round % 2 === 0 ? [away, home] : [home, away]);
    }

    const stationBase = shuffleWithSeed(stations, `${drawSeed}:stations:${round}`);
    const availableStations = rotate(stationBase, round - 1);

    pairs.forEach(([home, away], pairIndex) => {
      const bestStation = availableStations
        .slice()
        .sort((stationA, stationB) => {
          const penaltyA = usagePenalty(usage, home.id, away.id, stationA.id);
          const penaltyB = usagePenalty(usage, home.id, away.id, stationB.id);
          if (penaltyA !== penaltyB) return penaltyA - penaltyB;
          return (
            seededHash(`${drawSeed}:${round}:${pairIndex}:${stationA.id}`) -
            seededHash(`${drawSeed}:${round}:${pairIndex}:${stationB.id}`)
          );
        })[0];

      availableStations.splice(
        availableStations.findIndex((station) => station.id === bestStation.id),
        1
      );
      usage[home.id][bestStation.id] += 1;
      usage[away.id][bestStation.id] += 1;

      matches.push({
        id: `g-${round}-${pairIndex + 1}`,
        round,
        homeId: home.id,
        awayId: away.id,
        stationId: bestStation.id,
        game: pickGame(bestStation, `${drawSeed}-${round}-${pairIndex}-${home.id}-${away.id}`),
        homeScore: null,
        awayScore: null
      });
    });

    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
  }

  return matches;
}

export function isMatchComplete(match: Match | KnockoutLeg): boolean {
  return match.homeScore !== null && match.awayScore !== null;
}

export function allGroupMatchesComplete(matches: Match[]): boolean {
  return matches.length === 28 && matches.every(isMatchComplete);
}

export function calculateStandings(players: Player[], matches: Match[]): Standing[] {
  const rows = new Map<string, Standing>();

  players.forEach((player) => {
    rows.set(player.id, {
      playerId: player.id,
      position: 0,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 0
    });
  });

  matches.filter(isMatchComplete).forEach((match) => {
    const home = rows.get(match.homeId);
    const away = rows.get(match.awayId);
    if (!home || !away || match.homeScore === null || match.awayScore === null) return;

    home.played += 1;
    away.played += 1;
    home.goalsFor += match.homeScore;
    home.goalsAgainst += match.awayScore;
    away.goalsFor += match.awayScore;
    away.goalsAgainst += match.homeScore;

    if (match.homeScore > match.awayScore) {
      home.wins += 1;
      home.points += 3;
      away.losses += 1;
    } else if (match.homeScore < match.awayScore) {
      away.wins += 1;
      away.points += 3;
      home.losses += 1;
    } else {
      home.draws += 1;
      away.draws += 1;
      home.points += 1;
      away.points += 1;
    }
  });

  const headToHead = (aId: string, bId: string) => {
    const match = matches.find(
      (item) =>
        isMatchComplete(item) &&
        ((item.homeId === aId && item.awayId === bId) ||
          (item.homeId === bId && item.awayId === aId))
    );
    if (!match || match.homeScore === null || match.awayScore === null) return 0;
    const aGoals = match.homeId === aId ? match.homeScore : match.awayScore;
    const bGoals = match.homeId === bId ? match.homeScore : match.awayScore;
    return aGoals - bGoals;
  };

  return Array.from(rows.values())
    .map((row) => ({
      ...row,
      goalDifference: row.goalsFor - row.goalsAgainst
    }))
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.goalDifference !== a.goalDifference) return b.goalDifference - a.goalDifference;
      if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
      if (b.wins !== a.wins) return b.wins - a.wins;
      const direct = headToHead(b.playerId, a.playerId);
      if (direct !== 0) return direct;
      return playerName(players, a.playerId).localeCompare(playerName(players, b.playerId));
    })
    .map((row, index) => ({
      ...row,
      position: index + 1
    }));
}

export function seedRankings(state: TournamentState): Standing[] {
  return calculateStandings(state.players, state.groupMatches);
}

export function createQuarterfinals(state: TournamentState): KnockoutTie[] {
  const rankings = seedRankings(state);
  const pairs = [
    [rankings[0], rankings[7]],
    [rankings[1], rankings[6]],
    [rankings[2], rankings[5]],
    [rankings[3], rankings[4]]
  ];
  const stationOrder = state.stations.map((station) => station.id);

  return pairs.map(([higher, lower], index) => {
    const station = state.stations[index];
    const choice = {
      stationId: station.id,
      game: station.games[0]
    };
    const fallbackChoices: Record<string, StationChoice | null> = {};
    rankings.slice(0, 4).forEach((standing, choiceIndex) => {
      const selectedStationId = stationOrder[choiceIndex];
      const selectedStation = getStation(state.stations, selectedStationId) ?? state.stations[0];
      fallbackChoices[standing.playerId] = {
        stationId: selectedStation.id,
        game: selectedStation.games[0]
      };
    });

    return {
      id: `qf-${index + 1}`,
      stage: "quarterfinals",
      label: `Quartas ${index + 1}`,
      higherSeedId: higher.playerId,
      lowerSeedId: lower.playerId,
      playerAId: higher.playerId,
      playerBId: lower.playerId,
      choices: {
        ...fallbackChoices,
        [higher.playerId]: fallbackChoices[higher.playerId] ?? choice
      },
      legs: [
        {
          id: `qf-${index + 1}-leg-1`,
          label: "Jogo unico",
          hostSeed: "assigned",
          stationId: choice.stationId,
          game: choice.game,
          homeScore: null,
          awayScore: null
        }
      ],
      penaltyWinnerId: null,
      winnerId: null
    };
  });
}

function groupPosition(state: TournamentState, playerId: string): number {
  return seedRankings(state).find((standing) => standing.playerId === playerId)?.position ?? 99;
}

function orderedByGroupPosition(state: TournamentState, playerIds: string[]): string[] {
  return playerIds
    .slice()
    .sort((a, b) => groupPosition(state, a) - groupPosition(state, b));
}

export function createTwoLegTies(
  state: TournamentState,
  stage: "semifinals" | "final",
  playerPairs: Array<[string, string]>
): KnockoutTie[] {
  return playerPairs.map(([firstId, secondId], index) => {
    const [higherSeedId, lowerSeedId] = orderedByGroupPosition(state, [firstId, secondId]);
    const higherStation = state.stations[index % state.stations.length];
    const lowerStation = state.stations[(index + 2) % state.stations.length];
    const label = stage === "semifinals" ? `Semifinal ${index + 1}` : "Final";

    return {
      id: `${stage}-${index + 1}`,
      stage,
      label,
      higherSeedId,
      lowerSeedId,
      playerAId: higherSeedId,
      playerBId: lowerSeedId,
      choices: {
        [higherSeedId]: {
          stationId: higherStation.id,
          game: higherStation.games[0]
        },
        [lowerSeedId]: {
          stationId: lowerStation.id,
          game: lowerStation.games[0]
        }
      },
      legs: [
        {
          id: `${stage}-${index + 1}-leg-1`,
          label: "Ida",
          hostSeed: "lower",
          stationId: lowerStation.id,
          game: lowerStation.games[0],
          homeScore: null,
          awayScore: null
        },
        {
          id: `${stage}-${index + 1}-leg-2`,
          label: "Volta",
          hostSeed: "higher",
          stationId: higherStation.id,
          game: higherStation.games[0],
          homeScore: null,
          awayScore: null
        }
      ],
      penaltyWinnerId: null,
      winnerId: null
    };
  });
}

export function tiePlayersForLeg(tie: KnockoutTie, leg: KnockoutLeg): [string, string] {
  if (leg.hostSeed === "lower") return [tie.lowerSeedId, tie.higherSeedId];
  return [tie.higherSeedId, tie.lowerSeedId];
}

export function tieAggregate(tie: KnockoutTie): { higher: number; lower: number; complete: boolean } {
  let higher = 0;
  let lower = 0;
  let complete = true;

  tie.legs.forEach((leg) => {
    if (!isMatchComplete(leg) || leg.homeScore === null || leg.awayScore === null) {
      complete = false;
      return;
    }
    const [homeId] = tiePlayersForLeg(tie, leg);
    if (homeId === tie.higherSeedId) {
      higher += leg.homeScore;
      lower += leg.awayScore;
    } else {
      lower += leg.homeScore;
      higher += leg.awayScore;
    }
  });

  return { higher, lower, complete };
}

export function resolveTieWinner(tie: KnockoutTie): string | null {
  const aggregate = tieAggregate(tie);
  if (!aggregate.complete) return null;
  if (aggregate.higher > aggregate.lower) return tie.higherSeedId;
  if (aggregate.lower > aggregate.higher) return tie.lowerSeedId;
  return tie.penaltyWinnerId;
}

export function recalculateTie(tie: KnockoutTie): KnockoutTie {
  return {
    ...tie,
    winnerId: resolveTieWinner(tie)
  };
}

export function allTiesHaveWinners(ties: KnockoutTie[]): boolean {
  return ties.length > 0 && ties.every((tie) => tie.winnerId);
}

export function createSemifinalsFromQuarterfinals(state: TournamentState): KnockoutTie[] {
  const winners = state.knockout.quarterfinals.map((tie) => tie.winnerId).filter(Boolean) as string[];
  if (winners.length !== 4) return [];
  return createTwoLegTies(state, "semifinals", [
    [winners[0], winners[3]],
    [winners[1], winners[2]]
  ]);
}

export function createFinalFromSemifinals(state: TournamentState): KnockoutTie[] {
  const winners = state.knockout.semifinals.map((tie) => tie.winnerId).filter(Boolean) as string[];
  if (winners.length !== 2) return [];
  return createTwoLegTies(state, "final", [[winners[0], winners[1]]]);
}

export function availableGamesForStation(state: TournamentState, stationId: string): string[] {
  return getStation(state.stations, stationId)?.games ?? [];
}

export function applyChoiceToTie(
  tie: KnockoutTie,
  playerId: string,
  choice: StationChoice
): KnockoutTie {
  const choices = {
    ...tie.choices,
    [playerId]: choice
  };
  const updatedTie = {
    ...tie,
    choices
  };

  if (tie.stage === "quarterfinals") {
    return recalculateTie({
      ...updatedTie,
      legs: tie.legs.map((leg) => ({
        ...leg,
        stationId: playerId === tie.higherSeedId ? choice.stationId : leg.stationId,
        game: playerId === tie.higherSeedId ? choice.game : leg.game
      }))
    });
  }

  return recalculateTie({
    ...updatedTie,
    legs: tie.legs.map((leg) => {
      if (leg.hostSeed === "higher" && playerId === tie.higherSeedId) {
        return { ...leg, stationId: choice.stationId, game: choice.game };
      }
      if (leg.hostSeed === "lower" && playerId === tie.lowerSeedId) {
        return { ...leg, stationId: choice.stationId, game: choice.game };
      }
      return leg;
    })
  });
}

export function stationAlreadyChosen(tie: KnockoutTie, playerId: string, stationId: string): boolean {
  return Object.entries(tie.choices).some(
    ([choicePlayerId, choice]) => choicePlayerId !== playerId && choice?.stationId === stationId
  );
}
