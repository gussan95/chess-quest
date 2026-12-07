import { describe, expect, it } from 'vitest';
import {
  applyMove,
  claimDrawNow,
  createTimeline,
  createTimelineFromPgn,
  evaluateGameStatus,
  getCurrentFen,
  getCurrentStatus,
  getLegalMoves,
  getPositionKey,
  goToPly,
  INITIAL_FEN,
  parsePgn,
  playMoveOnTimeline,
  returnToMainline,
  stepBackward,
  stepForward,
  validateFen,
} from '@/engine/chessRules';

describe('チェスルールエンジン (chessRules)', () => {
  it('初期局面のFEN検証と合法手20手の生成ができる', () => {
    const valid = validateFen(INITIAL_FEN);
    expect(valid.valid).toBe(true);
    expect(getLegalMoves(INITIAL_FEN)).toHaveLength(20);
  });

  it('不正なFENを拒否しエラーを返す', () => {
    const res = validateFen('invalid-fen');
    expect(res.valid).toBe(false);
  });

  it('チェック状態ではチェック回避・合駒・チェック駒取りのみ合法になる', () => {
    // 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? ではなく、白e1キングに黒e8ルークで王手、間にピンなど
    // 白 Ke1, Qf3, Pd2 / 黒 Ke8, Re4 (e1キングに縦王手)
    const fen = '4k3/8/8/8/4r3/5Q2/3P4/4K3 w - - 0 1';
    const moves = getLegalMoves(fen);
    const ucis = moves.map((m) => m.uci);
    // e2 へ合駒、e4 のルーク取り、またはキングが d1/f1/d2以外の周辺へ逃げられる
    expect(ucis).toContain('f3e4'); // ルーク取り
    expect(ucis).toContain('f3e2'); // 合駒
    expect(ucis).not.toContain('d2d4'); // 王手放置は無効
    expect(ucis).not.toContain('e1e2'); // 利き筋への移動は無効
  });

  it('キャスリングの合法・非合法条件（通過マス攻撃時不可）を正しく判定する', () => {
    // 白 Ke1, Rh1, Ra1 / 黒 Ke8, Bf5 (f1やg1を狙う場合)
    // Bf8-c5 で g1 通過マスを攻撃はできないが、Ba6 で f1 を攻撃している局面
    const f1Attacked = '4k3/8/b7/8/8/8/8/R3K2R w KQ - 0 1';
    const moves1 = getLegalMoves(f1Attacked).map((m) => m.uci);
    expect(moves1).not.toContain('e1g1'); // f1 が攻撃されているためキングサイドキャスリング不可
    expect(moves1).toContain('e1c1'); // クイーンサイドは合法

    // チェック中はキャスリング不可
    const inCheck = '4k3/8/8/8/4r3/8/8/R3K2R w KQ - 0 1';
    const moves2 = getLegalMoves(inCheck).map((m) => m.uci);
    expect(moves2).not.toContain('e1g1');
    expect(moves2).not.toContain('e1c1');
  });

  it('アンパッサン（合法ケースとピンによる違法ケース）を判定する', () => {
    // 通常のアンパッサン合法局面
    const legalEpFen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
    expect(getLegalMoves(legalEpFen).map((m) => m.uci)).toContain('e5d6');

    // ピンによりアンパッサンが違法になる局面 (5段目に Ka5, Pe5, Pd5, R...h5)
    // a5 に白キング、h5 に黒ルーク、d5 黒ポーン、e5 白ポーン → e5xd6 で5段目が貫通して王手になる
    const pinnedEpFen = '4k3/8/8/K2pP2r/8/8/8/8 w - d6 0 1';
    expect(getLegalMoves(pinnedEpFen).map((m) => m.uci)).not.toContain('e5d6');
  });

  it('プロモーション（Q/R/B/N）を実行できる', () => {
    const fen = '4k3/1P6/8/8/8/8/8/4K3 w - - 0 1';
    const res = applyMove(fen, 'b7b8n');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.move.san).toBe('b8=N');
      expect(res.move.promotion).toBe('n');
    }
  });

  it('チェックメイト・ステイルメイト・駒不足引き分けを判定する', () => {
    // フールズメイト
    const mateFen = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    const mateStatus = evaluateGameStatus(mateFen, [getPositionKey(mateFen)]);
    expect(mateStatus.isGameOver).toBe(true);
    expect(mateStatus.termination).toBe('checkmate');
    expect(mateStatus.winner).toBe('b');

    // ステイルメイト (黒 Kh8, 白 Qf7, Kg6)
    const stalemateFen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    const staleStatus = evaluateGameStatus(stalemateFen, [getPositionKey(stalemateFen)]);
    expect(staleStatus.isGameOver).toBe(true);
    expect(staleStatus.termination).toBe('stalemate');
    expect(staleStatus.winner).toBeNull();

    // 駒不足 (K + N vs K)
    const insuffFen = '4k3/8/8/8/8/8/4N3/4K3 w - - 0 1';
    const insuffStatus = evaluateGameStatus(insuffFen, [getPositionKey(insuffFen)]);
    expect(insuffStatus.isGameOver).toBe(true);
    expect(insuffStatus.termination).toBe('insufficient-material');
  });

  it('3回同形反復は自動終局せず申請可能、5回反復で自動終局する', () => {
    const res = createTimeline(INITIAL_FEN);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    let tl = res.state;

    // 1往復で初期局面へ戻る (2回目)
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    for (const m of cycle) {
      const r = playMoveOnTimeline(tl, m);
      expect(r.ok).toBe(true);
      if (r.ok) tl = r.state;
    }
    let status = getCurrentStatus(tl);
    expect(status.isGameOver).toBe(false);
    expect(status.repetitionCount).toBe(2);

    // 次の反復の直前手 (f6g8 の手前: g1f3, g8f6, f3g1 を指した段階) で f6g8 が次手申請対象になる
    for (const m of ['g1f3', 'g8f6', 'f3g1']) {
      const r = playMoveOnTimeline(tl, m);
      if (r.ok) tl = r.state;
    }
    status = getCurrentStatus(tl);
    expect(status.claimableByMove.threefoldRepetitionMoves).toContain('f6g8');

    // 3回目達成 → まだ自動終局しないが claimableNow.threefoldRepetition が true
    const r3 = playMoveOnTimeline(tl, 'f6g8');
    if (r3.ok) tl = r3.state;
    status = getCurrentStatus(tl);
    expect(status.isGameOver).toBe(false);
    expect(status.repetitionCount).toBe(3);
    expect(status.claimableNow.threefoldRepetition).toBe(true);

    // 4回目 → 5回目で自動終局
    for (let rep = 4; rep <= 5; rep++) {
      for (const m of cycle) {
        const r = playMoveOnTimeline(tl, m);
        if (r.ok) tl = r.state;
      }
    }
    status = getCurrentStatus(tl);
    expect(status.isGameOver).toBe(true);
    expect(status.termination).toBe('fivefold-repetition');
  });

  it('同形反復キーはキャスリング権と実際に合法なアンパッサン有無を区別する', () => {
    // キャスリング権が異なる同一配置
    const keyWithCastle = getPositionKey('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const keyWithoutCastle = getPositionKey('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1');
    expect(keyWithCastle).not.toBe(keyWithoutCastle);

    // アンパッサンマス d6 があるが、ピンで実際にはアンパッサンが違法な場合は '-' 扱いになる
    const pinnedEp = getPositionKey('4k3/8/8/K2pP2r/8/8/8/8 w - d6 0 1');
    const noEp = getPositionKey('4k3/8/8/K2pP2r/8/8/8/8 w - - 0 1');
    expect(pinnedEp).toBe(noEp);

    // 合法アンパッサンがある場合は区別される
    const legalEp = getPositionKey('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    const legalNoEp = getPositionKey('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1');
    expect(legalEp).not.toBe(legalNoEp);
  });

  it('50手ルールは申請可能・75手ルールは自動終局・かつ75手目でもチェックメイトが優先される', () => {
    // halfmoveClock = 99 からの次手で 100 → claimableByMove.fiftyMoveRuleMoves に入る
    const fen99 = '4k3/8/8/8/8/8/8/4K2R w - - 99 70';
    const status99 = evaluateGameStatus(fen99, [getPositionKey(fen99)]);
    expect(status99.isGameOver).toBe(false);
    expect(status99.claimableByMove.fiftyMoveRuleMoves).toContain('h1g1');

    // halfmoveClock = 100 → 自動終局しないが claimableNow.fiftyMoveRule === true
    const fen100 = '4k3/8/8/8/8/8/8/4K2R w - - 100 71';
    const tlRes = createTimeline(fen100);
    expect(tlRes.ok).toBe(true);
    if (tlRes.ok) {
      const s100 = getCurrentStatus(tlRes.state);
      expect(s100.isGameOver).toBe(false);
      expect(s100.claimableNow.fiftyMoveRule).toBe(true);

      const claimed = claimDrawNow(tlRes.state, 'fifty-move-rule');
      expect(claimed.ok).toBe(true);
      if (claimed.ok) {
        expect(getCurrentStatus(claimed.state).termination).toBe('draw-by-claim');
      }
    }

    // halfmoveClock = 150 (チェックメイトでない) → 75手ルール自動終局
    const fen150 = '4k3/8/8/8/8/8/8/4K2R w - - 150 96';
    const status150 = evaluateGameStatus(fen150, [getPositionKey(fen150)]);
    expect(status150.isGameOver).toBe(true);
    expect(status150.termination).toBe('seventy-five-move-rule');

    // halfmoveClock = 150 かつ チェックメイト局面 (Kg6, Qg7 vs Kg8) → チェックメイト優先
    const mateAt150Fen = '6k1/6Q1/6K1/8/8/8/8/8 b - - 150 96';
    const mateAt150 = evaluateGameStatus(mateAt150Fen, [getPositionKey(mateAt150Fen)]);
    expect(mateAt150.isGameOver).toBe(true);
    expect(mateAt150.termination).toBe('checkmate');
    expect(mateAt150.winner).toBe('w');
  });

  it('棋譜の途中から別手を指しても元の棋譜を破壊せず検討ラインから戻れる', () => {
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6';
    const loaded = createTimelineFromPgn(pgn);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;

    let tl = loaded.state;
    expect(tl.mainline).toHaveLength(6);

    // 2手目（1. e4 e5 の後）へ戻る
    tl = goToPly(tl, 2);
    expect(getCurrentFen(tl)).toBe(tl.mainline[1].fenAfter);

    // 元の3手目(Nf3)とは異なる手 (d2d4) を指す
    const branchRes = playMoveOnTimeline(tl, 'd2d4');
    expect(branchRes.ok).toBe(true);
    if (!branchRes.ok) return;
    tl = branchRes.state;

    expect(tl.exploration).not.toBeNull();
    expect(tl.mainline).toHaveLength(6); // 元棋譜は一切壊れていない
    expect(tl.mainline[2].uci).toBe('g1f3');

    // 元の棋譜に戻る
    tl = returnToMainline(tl);
    expect(tl.exploration).toBeNull();
    expect(tl.currentPly).toBe(2);

    // 前後移動テスト
    tl = stepForward(tl);
    expect(tl.currentPly).toBe(3);
    tl = stepBackward(tl);
    expect(tl.currentPly).toBe(2);
  });

  it('PGNに分岐やコメントが含まれる場合は警告を返しつつメインラインを読み込む', () => {
    const pgnWithNotes = '1. e4 {好手} e5 (1... c5) 2. Nf3 $1 Nc6';
    const parsed = parsePgn(pgnWithNotes);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
      expect(parsed.warnings.length).toBeGreaterThanOrEqual(2);
    }
  });
});
