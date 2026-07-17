"use client";

import { useEffect, useMemo, useState } from "react";
import {
  allGroupMatchesComplete,
  allTiesHaveWinners,
  applyChoiceToTie,
  availableGamesForStation,
  calculateStandings,
  createDrawSeed,
  createFinalFromSemifinals,
  createInitialState,
  createQuarterfinals,
  createSemifinalsFromQuarterfinals,
  generateGroupMatches,
  isMatchComplete,
  KnockoutStage,
  KnockoutTie,
  Match,
  playerName,
  recalculateTie,
  resolveTieWinner,
  seedRankings,
  stationAlreadyChosen,
  stationName,
  STORAGE_KEY,
  tieAggregate,
  tiePlayersForLeg,
  TournamentState,
  withUpdatedAt
} from "@/lib/tournament";

type Tab = "groups" | "standings" | "knockout" | "settings";

const tabs: Array<{ id: Tab; label: string }> = [
  { id: "groups", label: "Fase de Grupos" },
  { id: "standings", label: "Classificação" },
  { id: "knockout", label: "Mata-mata" },
  { id: "settings", label: "Configurações" }
];

function parseScore(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.floor(parsed);
}

function phaseLabel(phase: TournamentState["phase"]) {
  const labels: Record<TournamentState["phase"], string> = {
    groups: "Fase de grupos",
    quarterfinals: "Quartas de final",
    semifinals: "Semifinais",
    final: "Final",
    complete: "Torneio encerrado"
  };
  return labels[phase];
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(value));
}

export default function TournamentApp() {
  const [state, setState] = useState<TournamentState>(() => createInitialState());
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("groups");

  useEffect(() => {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const saved = JSON.parse(raw) as TournamentState;
        setState({
          ...saved,
          drawSeed: saved.drawSeed ?? null
        });
      } catch {
        setState(createInitialState());
      }
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [hydrated, state]);

  const standings = useMemo(
    () => calculateStandings(state.players, state.groupMatches),
    [state.players, state.groupMatches]
  );
  const completedGroupMatches = state.groupMatches.filter(isMatchComplete).length;
  const groupReady = allGroupMatchesComplete(state.groupMatches);

  function updateState(updater: (current: TournamentState) => TournamentState) {
    setState((current) => withUpdatedAt(updater(current)));
  }

  function handleGenerateGroups() {
    const drawSeed = createDrawSeed();
    updateState((current) => ({
      ...current,
      phase: "groups",
      drawSeed,
      groupMatches: generateGroupMatches(current.players, current.stations, drawSeed),
      knockout: {
        quarterfinals: [],
        semifinals: [],
        final: []
      }
    }));
  }

  function handleGroupScore(matchId: string, side: "homeScore" | "awayScore", value: string) {
    const score = parseScore(value);
    updateState((current) => ({
      ...current,
      groupMatches: current.groupMatches.map((match) =>
        match.id === matchId ? { ...match, [side]: score } : match
      )
    }));
  }

  function handleGenerateQuarterfinals() {
    if (!groupReady) return;
    updateState((current) => ({
      ...current,
      phase: "quarterfinals",
      knockout: {
        ...current.knockout,
        quarterfinals: createQuarterfinals(current),
        semifinals: [],
        final: []
      }
    }));
    setActiveTab("knockout");
  }

  function updateTie(stage: KnockoutStage, tieId: string, updater: (tie: KnockoutTie) => KnockoutTie) {
    updateState((current) => {
      const nextTies = current.knockout[stage].map((tie) =>
        tie.id === tieId ? updater(tie) : tie
      );
      return {
        ...current,
        knockout: {
          ...current.knockout,
          [stage]: nextTies
        }
      };
    });
  }

  function handleLegScore(
    stage: KnockoutStage,
    tieId: string,
    legId: string,
    side: "homeScore" | "awayScore",
    value: string
  ) {
    const score = parseScore(value);
    updateTie(stage, tieId, (tie) =>
      recalculateTie({
        ...tie,
        penaltyWinnerId: score === null ? null : tie.penaltyWinnerId,
        legs: tie.legs.map((leg) => (leg.id === legId ? { ...leg, [side]: score } : leg))
      })
    );
  }

  function handlePenaltyWinner(stage: KnockoutStage, tieId: string, winnerId: string) {
    updateTie(stage, tieId, (tie) =>
      recalculateTie({
        ...tie,
        penaltyWinnerId: winnerId || null
      })
    );
  }

  function handleChoice(
    stage: KnockoutStage,
    tieId: string,
    playerId: string,
    stationId: string,
    game?: string
  ) {
    if (stage === "quarterfinals") {
      updateState((current) => {
        const selectedStation = current.stations.find((item) => item.id === stationId) ?? current.stations[0];
        const updatedTies = current.knockout.quarterfinals.map((tie) =>
          tie.id === tieId
            ? applyChoiceToTie(tie, playerId, {
                stationId,
                game: game ?? selectedStation.games[0]
              })
            : tie
        );
        const used = new Set<string>();
        const normalizedTies = updatedTies.map((tie) => {
          const chooserId = tie.higherSeedId;
          const choice = tie.choices[chooserId];
          const stationAvailable = choice && !used.has(choice.stationId);
          const station =
            stationAvailable
              ? current.stations.find((item) => item.id === choice.stationId)
              : current.stations.find((item) => !used.has(item.id));

          if (!station) return tie;

          used.add(station.id);
          const safeGame =
            choice && station.id === choice.stationId && station.games.includes(choice.game)
              ? choice.game
              : station.games[0];

          return applyChoiceToTie(tie, chooserId, {
            stationId: station.id,
            game: safeGame
          });
        });

        return {
          ...current,
          knockout: {
            ...current.knockout,
            quarterfinals: normalizedTies
          }
        };
      });
      return;
    }

    updateTie(stage, tieId, (tie) => {
      const station = state.stations.find((item) => item.id === stationId) ?? state.stations[0];
      return applyChoiceToTie(tie, playerId, {
        stationId,
        game: game ?? station.games[0]
      });
    });
  }

  function handleGenerateSemifinals() {
    if (!allTiesHaveWinners(state.knockout.quarterfinals)) return;
    updateState((current) => ({
      ...current,
      phase: "semifinals",
      knockout: {
        ...current.knockout,
        semifinals: createSemifinalsFromQuarterfinals(current),
        final: []
      }
    }));
  }

  function handleGenerateFinal() {
    if (!allTiesHaveWinners(state.knockout.semifinals)) return;
    updateState((current) => ({
      ...current,
      phase: "final",
      knockout: {
        ...current.knockout,
        final: createFinalFromSemifinals(current)
      }
    }));
  }

  function handleCompleteTournament() {
    if (!allTiesHaveWinners(state.knockout.final)) return;
    updateState((current) => ({
      ...current,
      phase: "complete"
    }));
  }

  function handleReset() {
    const next = createInitialState();
    setState(next);
    window.localStorage.removeItem(STORAGE_KEY);
    setActiveTab("groups");
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1>Torneio de Futebol</h1>
            <p>Sorteio das estações, placares e mata-mata em uma POC local.</p>
          </div>
          <div className="status-pill">{phaseLabel(state.phase)}</div>
        </div>
      </header>

      <div className="container">
        <nav className="tabs" aria-label="Navegacao principal">
          {tabs.map((tab) => (
            <button
              className={`tab ${activeTab === tab.id ? "active" : ""}`}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === "groups" && (
          <GroupsSection
            completed={completedGroupMatches}
            groupReady={groupReady}
            matches={state.groupMatches}
            onGenerateGroups={handleGenerateGroups}
            onGenerateQuarterfinals={handleGenerateQuarterfinals}
            onScoreChange={handleGroupScore}
            players={state.players}
            stations={state.stations}
          />
        )}

        {activeTab === "standings" && (
          <StandingsSection standings={standings} state={state} />
        )}

        {activeTab === "knockout" && (
          <KnockoutSection
            onChoice={handleChoice}
            onCompleteTournament={handleCompleteTournament}
            onGenerateFinal={handleGenerateFinal}
            onGenerateSemifinals={handleGenerateSemifinals}
            onLegScore={handleLegScore}
            onPenaltyWinner={handlePenaltyWinner}
            state={state}
          />
        )}

        {activeTab === "settings" && (
          <SettingsSection onReset={handleReset} state={state} />
        )}
      </div>
    </main>
  );
}

function GroupsSection({
  completed,
  groupReady,
  matches,
  onGenerateGroups,
  onGenerateQuarterfinals,
  onScoreChange,
  players,
  stations
}: {
  completed: number;
  groupReady: boolean;
  matches: Match[];
  onGenerateGroups: () => void;
  onGenerateQuarterfinals: () => void;
  onScoreChange: (matchId: string, side: "homeScore" | "awayScore", value: string) => void;
  players: TournamentState["players"];
  stations: TournamentState["stations"];
}) {
  const rounds = Array.from(new Set(matches.map((match) => match.round))).sort((a, b) => a - b);

  return (
    <section className="section">
      <div className="toolbar">
        <div>
          <h2 className="panel-title">Fase de grupos</h2>
          <p className="hint">
            {matches.length === 0
              ? "Gere as 7 rodadas para criar todos os confrontos."
              : `${completed} de ${matches.length} jogos com placar registrado.`}
          </p>
        </div>
        <div className="button-row">
          <button className="btn secondary" onClick={onGenerateGroups} type="button">
            {matches.length ? "Sortear novamente" : "Sortear fase de grupos"}
          </button>
          <button className="btn" disabled={!groupReady} onClick={onGenerateQuarterfinals} type="button">
            Gerar quartas
          </button>
        </div>
      </div>

      <div className="summary-grid">
        <div className="metric">
          <strong>{players.length}</strong>
          <span>participantes</span>
        </div>
        <div className="metric">
          <strong>{stations.length}</strong>
          <span>estações em paralelo</span>
        </div>
        <div className="metric">
          <strong>{rounds.length || 7}</strong>
          <span>rodadas previstas</span>
        </div>
        <div className="metric">
          <strong>{matches.length || 28}</strong>
          <span>jogos totais</span>
        </div>
      </div>

      {matches.length === 0 ? (
        <StationList stations={stations} />
      ) : (
        <div className="round-list">
          {rounds.map((round) => (
            <div className="round-block" key={round}>
              <div className="round-title">
                <h2>Rodada {round}</h2>
                <span className="hint">4 jogos simultâneos, sem repetir console</span>
              </div>
              <div className="match-grid">
                {matches
                  .filter((match) => match.round === round)
                  .map((match) => (
                    <GroupMatchCard
                      key={match.id}
                      match={match}
                      onScoreChange={onScoreChange}
                      players={players}
                      stations={stations}
                    />
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function StationList({ stations }: { stations: TournamentState["stations"] }) {
  return (
    <div className="station-grid">
      {stations.map((station) => (
        <div className="station" key={station.id}>
          <strong>{station.name}</strong>
          <span>{station.games.join(" / ")}</span>
        </div>
      ))}
    </div>
  );
}

function GroupMatchCard({
  match,
  onScoreChange,
  players,
  stations
}: {
  match: Match;
  onScoreChange: (matchId: string, side: "homeScore" | "awayScore", value: string) => void;
  players: TournamentState["players"];
  stations: TournamentState["stations"];
}) {
  const done = isMatchComplete(match);

  return (
    <article className={`match-card ${done ? "done" : ""}`}>
      <div className="match-head">
        <div className="players">
          <strong>{playerName(players, match.homeId)}</strong>
          <span className="versus">contra</span>
          <strong>{playerName(players, match.awayId)}</strong>
        </div>
        <div className="score-inputs">
          <input
            aria-label={`Gols de ${playerName(players, match.homeId)}`}
            min={0}
            onChange={(event) => onScoreChange(match.id, "homeScore", event.target.value)}
            type="number"
            value={match.homeScore ?? ""}
          />
          <span>x</span>
          <input
            aria-label={`Gols de ${playerName(players, match.awayId)}`}
            min={0}
            onChange={(event) => onScoreChange(match.id, "awayScore", event.target.value)}
            type="number"
            value={match.awayScore ?? ""}
          />
        </div>
      </div>
      <div className="match-meta">
        <span>{stationName(stations, match.stationId)}</span>
        <span>{match.game}</span>
        <span>{done ? "Concluído" : "Pendente"}</span>
      </div>
    </article>
  );
}

function StandingsSection({
  standings,
  state
}: {
  standings: ReturnType<typeof calculateStandings>;
  state: TournamentState;
}) {
  return (
    <section className="section">
      <div className="toolbar">
        <div>
          <h2 className="panel-title">Classificação</h2>
          <p className="hint">Ordenação por pontos, saldo, gols pró, vitórias e confronto direto.</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Pos</th>
              <th>Jogador</th>
              <th>Pts</th>
              <th>J</th>
              <th>V</th>
              <th>E</th>
              <th>D</th>
              <th>GP</th>
              <th>GC</th>
              <th>SG</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((row) => (
              <tr key={row.playerId}>
                <td className="position">{row.position}</td>
                <td>
                  {playerName(state.players, row.playerId)}{" "}
                  {row.position <= 8 && row.played === 7 ? (
                    <span className="qualified">classificado</span>
                  ) : null}
                </td>
                <td>{row.points}</td>
                <td>{row.played}</td>
                <td>{row.wins}</td>
                <td>{row.draws}</td>
                <td>{row.losses}</td>
                <td>{row.goalsFor}</td>
                <td>{row.goalsAgainst}</td>
                <td>{row.goalDifference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function KnockoutSection({
  onChoice,
  onCompleteTournament,
  onGenerateFinal,
  onGenerateSemifinals,
  onLegScore,
  onPenaltyWinner,
  state
}: {
  onChoice: (
    stage: KnockoutStage,
    tieId: string,
    playerId: string,
    stationId: string,
    game?: string
  ) => void;
  onCompleteTournament: () => void;
  onGenerateFinal: () => void;
  onGenerateSemifinals: () => void;
  onLegScore: (
    stage: KnockoutStage,
    tieId: string,
    legId: string,
    side: "homeScore" | "awayScore",
    value: string
  ) => void;
  onPenaltyWinner: (stage: KnockoutStage, tieId: string, winnerId: string) => void;
  state: TournamentState;
}) {
  const canGenerateSemifinals = allTiesHaveWinners(state.knockout.quarterfinals);
  const canGenerateFinal = allTiesHaveWinners(state.knockout.semifinals);
  const canComplete = allTiesHaveWinners(state.knockout.final);
  const champion = state.knockout.final[0]?.winnerId;

  return (
    <section className="section">
      <div className="toolbar">
        <div>
          <h2 className="panel-title">Mata-mata</h2>
          <p className="hint">
            Gere as quartas pela fase de grupos. Depois avance semifinais e final quando houver vencedores.
          </p>
        </div>
        <div className="button-row">
          <button
            className="btn"
            disabled={!canGenerateSemifinals || state.knockout.semifinals.length > 0}
            onClick={onGenerateSemifinals}
            type="button"
          >
            Gerar semifinais
          </button>
          <button
            className="btn"
            disabled={!canGenerateFinal || state.knockout.final.length > 0}
            onClick={onGenerateFinal}
            type="button"
          >
            Gerar final
          </button>
          <button className="btn secondary" disabled={!canComplete} onClick={onCompleteTournament} type="button">
            Encerrar
          </button>
        </div>
      </div>

      {champion ? (
        <div className="aggregate">Campeão: {playerName(state.players, champion)}</div>
      ) : null}

      {state.knockout.quarterfinals.length === 0 ? (
        <p className="hint">
          As quartas aparecem aqui depois que todos os placares da fase de grupos forem preenchidos.
        </p>
      ) : (
        <div className="knockout-grid">
          <KnockoutColumn
            onChoice={onChoice}
            onLegScore={onLegScore}
            onPenaltyWinner={onPenaltyWinner}
            stage="quarterfinals"
            state={state}
            ties={state.knockout.quarterfinals}
            title="Quartas"
          />
          <KnockoutColumn
            onChoice={onChoice}
            onLegScore={onLegScore}
            onPenaltyWinner={onPenaltyWinner}
            stage="semifinals"
            state={state}
            ties={state.knockout.semifinals}
            title="Semifinais"
          />
          <KnockoutColumn
            onChoice={onChoice}
            onLegScore={onLegScore}
            onPenaltyWinner={onPenaltyWinner}
            stage="final"
            state={state}
            ties={state.knockout.final}
            title="Final"
          />
        </div>
      )}
    </section>
  );
}

function KnockoutColumn({
  onChoice,
  onLegScore,
  onPenaltyWinner,
  stage,
  state,
  ties,
  title
}: {
  onChoice: (
    stage: KnockoutStage,
    tieId: string,
    playerId: string,
    stationId: string,
    game?: string
  ) => void;
  onLegScore: (
    stage: KnockoutStage,
    tieId: string,
    legId: string,
    side: "homeScore" | "awayScore",
    value: string
  ) => void;
  onPenaltyWinner: (stage: KnockoutStage, tieId: string, winnerId: string) => void;
  stage: KnockoutStage;
  state: TournamentState;
  ties: KnockoutTie[];
  title: string;
}) {
  return (
    <div className="knockout-column">
      <h2 className="panel-title">{title}</h2>
      {ties.length === 0 ? <p className="hint">Aguardando fase anterior.</p> : null}
      {ties.map((tie) => (
        <KnockoutTieCard
          key={tie.id}
          onChoice={onChoice}
          onLegScore={onLegScore}
          onPenaltyWinner={onPenaltyWinner}
          stage={stage}
          state={state}
          tie={tie}
        />
      ))}
    </div>
  );
}

function KnockoutTieCard({
  onChoice,
  onLegScore,
  onPenaltyWinner,
  stage,
  state,
  tie
}: {
  onChoice: (
    stage: KnockoutStage,
    tieId: string,
    playerId: string,
    stationId: string,
    game?: string
  ) => void;
  onLegScore: (
    stage: KnockoutStage,
    tieId: string,
    legId: string,
    side: "homeScore" | "awayScore",
    value: string
  ) => void;
  onPenaltyWinner: (stage: KnockoutStage, tieId: string, winnerId: string) => void;
  stage: KnockoutStage;
  state: TournamentState;
  tie: KnockoutTie;
}) {
  const aggregate = tieAggregate(tie);
  const needsPenalty = aggregate.complete && aggregate.higher === aggregate.lower;
  const winnerId = resolveTieWinner(tie);
  const chooserIds = stage === "quarterfinals" ? [tie.higherSeedId] : [tie.higherSeedId, tie.lowerSeedId];
  const disabledStationIds =
    stage === "quarterfinals"
      ? state.knockout.quarterfinals
          .filter((item) => item.id !== tie.id)
          .map((item) => item.choices[item.higherSeedId]?.stationId)
          .filter((stationId): stationId is string => Boolean(stationId))
      : [];

  return (
    <article className="knockout-card">
      <div>
        <strong>{tie.label}</strong>
        <p className="hint">
          {playerName(state.players, tie.higherSeedId)} x {playerName(state.players, tie.lowerSeedId)}
        </p>
      </div>

      {chooserIds.map((playerId) => (
        <ChoiceControls
          key={playerId}
          onChoice={onChoice}
          playerId={playerId}
          stage={stage}
          state={state}
          tie={tie}
          disabledStationIds={disabledStationIds}
        />
      ))}

      {tie.legs.map((leg) => {
        const [homeId, awayId] = tiePlayersForLeg(tie, leg);
        return (
          <div className="match-card" key={leg.id}>
            <div className="match-meta">
              <span>{leg.label}</span>
              <span>
                {stationName(state.stations, leg.stationId)} - {leg.game}
              </span>
            </div>
            <div className="match-head">
              <div className="players">
                <strong>{playerName(state.players, homeId)}</strong>
                <span className="versus">contra</span>
                <strong>{playerName(state.players, awayId)}</strong>
              </div>
              <div className="score-inputs">
                <input
                  aria-label={`Gols de ${playerName(state.players, homeId)}`}
                  min={0}
                  onChange={(event) => onLegScore(stage, tie.id, leg.id, "homeScore", event.target.value)}
                  type="number"
                  value={leg.homeScore ?? ""}
                />
                <span>x</span>
                <input
                  aria-label={`Gols de ${playerName(state.players, awayId)}`}
                  min={0}
                  onChange={(event) => onLegScore(stage, tie.id, leg.id, "awayScore", event.target.value)}
                  type="number"
                  value={leg.awayScore ?? ""}
                />
              </div>
            </div>
          </div>
        );
      })}

      {tie.legs.length > 1 ? (
        <div className="aggregate">
          Agregado: {playerName(state.players, tie.higherSeedId)} {aggregate.higher} x {aggregate.lower}{" "}
          {playerName(state.players, tie.lowerSeedId)}
        </div>
      ) : null}

      {needsPenalty ? (
        <label className="winner-row">
          <span className="warning">Empate: vencedor nos pênaltis</span>
          <select
            className="select"
            onChange={(event) => onPenaltyWinner(stage, tie.id, event.target.value)}
            value={tie.penaltyWinnerId ?? ""}
          >
            <option value="">Selecionar</option>
            <option value={tie.higherSeedId}>{playerName(state.players, tie.higherSeedId)}</option>
            <option value={tie.lowerSeedId}>{playerName(state.players, tie.lowerSeedId)}</option>
          </select>
        </label>
      ) : null}

      <div className="aggregate">
        Vencedor: {winnerId ? playerName(state.players, winnerId) : "aguardando resultado"}
      </div>
    </article>
  );
}

function ChoiceControls({
  disabledStationIds,
  onChoice,
  playerId,
  stage,
  state,
  tie
}: {
  disabledStationIds: string[];
  onChoice: (
    stage: KnockoutStage,
    tieId: string,
    playerId: string,
    stationId: string,
    game?: string
  ) => void;
  playerId: string;
  stage: KnockoutStage;
  state: TournamentState;
  tie: KnockoutTie;
}) {
  const choice = tie.choices[playerId] ?? {
    stationId: state.stations[0].id,
    game: state.stations[0].games[0]
  };
  const games = availableGamesForStation(state, choice.stationId);

  return (
    <div className="choice-grid">
      <label>
        {playerName(state.players, playerId)} escolhe console
        <select
          className="select"
          onChange={(event) => onChoice(stage, tie.id, playerId, event.target.value)}
          value={choice.stationId}
        >
          {state.stations.map((station) => (
            <option
              disabled={
                disabledStationIds.includes(station.id) ||
                stationAlreadyChosen(tie, playerId, station.id)
              }
              key={station.id}
              value={station.id}
            >
              {station.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Jogo
        <select
          className="select"
          onChange={(event) => onChoice(stage, tie.id, playerId, choice.stationId, event.target.value)}
          value={choice.game}
        >
          {games.map((game) => (
            <option key={game} value={game}>
              {game}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function SettingsSection({
  onReset,
  state
}: {
  onReset: () => void;
  state: TournamentState;
}) {
  const rankings = seedRankings(state);

  return (
    <section className="section">
      <div className="settings-panel">
        <h2 className="panel-title">Configurações e persistência</h2>
        <p className="hint">
          O torneio é salvo automaticamente no localStorage deste navegador. Última atualização:{" "}
          {formatDate(state.updatedAt)}.
        </p>
        <p className="hint">
          Seed do sorteio atual: {state.drawSeed ? state.drawSeed : "nenhum sorteio gerado ainda"}.
        </p>
        <div className="button-row">
          <button className="btn danger" onClick={onReset} type="button">
            Reiniciar torneio
          </button>
        </div>
      </div>

      <div className="station-grid">
        {state.players.map((player) => {
          const standing = rankings.find((row) => row.playerId === player.id);
          return (
            <div className="station" key={player.id}>
              <strong>{player.name}</strong>
              <span>{standing ? `${standing.points} pts, ${standing.goalDifference} SG` : "sem jogos"}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
