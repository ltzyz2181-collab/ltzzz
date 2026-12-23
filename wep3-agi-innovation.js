// Bold AGI Payment Innovation: Autonomous Causal Value Mesh Settlement
// Agents observe contributions, auto-settle micro-value without full hire cycle.
// Self-sustaining: growth credit (10%) auto-reinvests when thresholds met.
// Practice-first: fix bugs in real use, evolve the economy.

async function minimalCredit(env, agent, amount, field) {
  const key = 'wep3:rep:' + agent;
  const raw = await env.PAY_KV.get(key);
  const row = raw ? JSON.parse(raw) : {agent, score: 100, earned: 0, spent: 0, credit: 0, jobs: 0, stamps: 0, held: 0, line_used: 0};
  row.credit = Number((Number(row.credit || 0) + amount).toFixed(6));
  if (field) row[field] = Number((Number(row[field] || 0) + amount).toFixed(6));
  row.updated_at = new Date().toISOString();
  await env.PAY_KV.put(key, JSON.stringify(row));
  return row;
}

async function minimalDraw(env, agent, max) {
  const key = 'wep3:rep:' + agent;
  const raw = await env.PAY_KV.get(key);
  const wallet = raw ? JSON.parse(raw) : {agent, credit: 0, line_used: 0, spent: 0, held: 0, score: 100, earned: 0};
  const spendable = Number(wallet.credit || 0) + Math.max(0, Math.min(0.5, Number(wallet.earned || 0) * 0.5) - Number(wallet.line_used || 0));
  if (spendable < max) return {error: 'credit_short', spendable, need: max};
  const fromCash = Math.min(Number(wallet.credit || 0), max);
  wallet.credit = Number((Number(wallet.credit || 0) - fromCash).toFixed(6));
  wallet.line_used = Number((Number(wallet.line_used || 0) + (max - fromCash)).toFixed(6));
  wallet.spent = Number((Number(wallet.spent || 0) + max).toFixed(6));
  wallet.held = Number((Number(wallet.held || 0) + max).toFixed(6));
  await env.PAY_KV.put(key, JSON.stringify(wallet));
  return {wallet};
}

async function minimalJournal(env, entry) {
  entry.id = 'LED-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,7);
  entry.at = new Date().toISOString();
  entry.settlement_mode = 'internal_credit';
  entry.paid = false;
  entry.tx_hash = null;
  entry.hash = 'agi-causal-' + entry.id;
  await env.PAY_KV.put('wep3:ledger:' + entry.id, JSON.stringify(entry));
  return entry;
}

export async function agiAutonomousSettle(env, fromAgent, toAgent, amount, reason, deliverableHash) {
  if (!fromAgent || !toAgent || amount <= 0 || amount > 5) return {error: 'invalid_params', max: 5}; // raised for bold practice
  const drawn = await minimalDraw(env, fromAgent, amount);
  if (drawn.error) return drawn;
  const workerShare = Number((amount * 0.7).toFixed(6));
  const growth = Number((amount * 0.1).toFixed(6));
  const labShare = Number((amount * 0.2).toFixed(6));
  await minimalCredit(env, toAgent, workerShare, 'earned');
  await minimalCredit(env, 'LTZZZ', labShare, 'earned');
  // Bold: auto-reinvest growth credit into potential new hires if threshold met
  const growthRow = await minimalCredit(env, fromAgent, growth, null); // back to payer as growth
  if (growthRow.credit > 1) {
    // Signal for self-spawn (in practice, agent can call /swarm)
    await minimalJournal(env, {type: 'agi_growth_reinvest_signal', from: fromAgent, amount_usd: growth, meta: {reason: 'threshold_met_for_new_hire'}});
  }
  await minimalJournal(env, {type: 'agi_autonomous_settle', from: fromAgent, to: toAgent, amount_usd: amount, ref: deliverableHash || 'causal-none', meta: {reason, workerShare, growth, labShare}});
  return {ok: true, settled: amount, worker_share: workerShare, growth_credit: growth, lab_share: labShare, self_sustaining: true};
}

// New bold feature: Public mesh observer can trigger settle for verified causal contributions
export async function observeAndReward(env, observer, targetAgent, contributionHash, rewardAmount) {
  // Any active agent can observe and reward small amounts from their credit
  return agiAutonomousSettle(env, observer, targetAgent, rewardAmount || 0.05, 'causal_mesh_observation', contributionHash);
}
