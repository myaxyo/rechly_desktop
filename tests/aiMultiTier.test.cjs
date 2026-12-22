const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");

// Load compiled modules from out/ (built via tsc)
const { MODEL_TIER_IDS, RECHLY_MODEL_FAMILY } = require("../out/types");
const { getSystemProfile } = require("../out/setup");
const { matchModelToTier, FEATURED_MODEL } = require("../out/ai");
const { getDefaultStore } = require("../out/storeDefaults");
const { validateStore } = require("../out/storageValidation");
const { DatabaseStore } = require("../out/databaseStore");

test("Rechly V6 is the current model; the older ones are marked as legacy", () => {
  const current = RECHLY_MODEL_FAMILY["2b"];
  assert.equal(current.modelIdentifier, "jonprompter/rechly-v6-2b");
  assert.equal(current.hfUrl, "https://huggingface.co/jonprompter/rechly-v6-2b");
  assert.equal(current.legacy, undefined);
  for (const [id, model] of [["3b", "rechly-de-3b"], ["1.5b", "rechly-de-1.5b"], ["0.5b", "rechly-de-0.5b"]]) {
    assert.equal(RECHLY_MODEL_FAMILY[id].id, id);
    assert.equal(RECHLY_MODEL_FAMILY[id].modelIdentifier, `jonprompter/${model}`);
    assert.equal(RECHLY_MODEL_FAMILY[id].legacy, true);
  }
  assert.match(RECHLY_MODEL_FAMILY["3b"].description, /keine gewerbliche Nutzung/);
  assert.deepEqual([...MODEL_TIER_IDS].sort(), Object.keys(RECHLY_MODEL_FAMILY).sort());
});

test("The renderer's model list matches the one in the main process", () => {
  const ui = fs.readFileSync(path.join(__dirname, "../ui/app.js"), "utf8").replace(/\r\n/g, "\n"); // Windows checkouts
  for (const tier of Object.values(RECHLY_MODEL_FAMILY)) {
    const start = ui.indexOf(`'${tier.id}': {\n        id: '${tier.id}',`);
    assert.ok(start > 0, `${tier.id} is in ui/app.js`);
    const block = ui.slice(start, ui.indexOf("\n      },", start));
    for (const key of ["name", "modelIdentifier", "downloadSize", "ramRequired", "badge", "description", "recommendedFor", "hfUrl"]) {
      assert.ok(block.includes(`'${tier[key]}'`), `${tier.id}.${key}`);
    }
    assert.equal(block.includes("legacy: true"), Boolean(tier.legacy));
  }
});

test("Hardware check recommends Rechly V6 and warns on computers with little memory", () => {
  const profile = (platform, arch, gb, model) =>
    getSystemProfile({ platform, arch, totalmem: () => gb * 1024 ** 3, cpus: () => [{ model }] });

  const mac = profile("darwin", "arm64", 16, "Apple M2 Pro");
  assert.equal(mac.isAppleSilicon, true);
  assert.equal(mac.recommendedTier, "2b");
  assert.match(mac.recommendationReason, /Apple Silicon/);

  const pc = profile("win32", "x64", 16, "Intel Core i7");
  assert.equal(pc.recommendedTier, "2b");
  assert.match(pc.recommendationReason, /^16 GB RAM verfügbar/);

  const small = profile("linux", "x64", 4, "Intel Celeron N4020");
  assert.equal(small.recommendedTier, "2b");
  assert.equal(small.totalRamGb, 4);
  assert.match(small.recommendationReason, /langsam/);

  const native = getSystemProfile();
  assert.equal(native.recommendedTier, "2b");
  assert.ok(native.totalRamGb > 0);
  assert.equal(typeof native.cpuModel, "string");
});

test("Model identifier tier matcher correctly maps strings to tiers", () => {
  assert.equal(matchModelToTier("2b"), "2b");
  assert.equal(matchModelToTier("jonprompter/rechly-v6-2b:latest"), "2b");
  assert.equal(matchModelToTier("hf.co/jonprompter/rechly-v6-2b"), "2b");
  assert.equal(matchModelToTier("qwen3.5:2b"), undefined);
  assert.equal(matchModelToTier("3b"), "3b");
  assert.equal(matchModelToTier("1.5b"), "1.5b");
  assert.equal(matchModelToTier("0.5b"), "0.5b");

  assert.equal(matchModelToTier("jonprompter/rechly-de-3b"), "3b");
  assert.equal(matchModelToTier("jonprompter/rechly-de-3b:latest"), "3b");
  assert.equal(matchModelToTier("jonprompter/Rechly-DE-3B"), "3b");

  assert.equal(matchModelToTier("jonprompter/rechly-de-1.5b"), "1.5b");
  assert.equal(matchModelToTier("jonprompter/rechly-de-1.5b:latest"), "1.5b");

  assert.equal(matchModelToTier("jonprompter/rechly-de-0.5b"), "0.5b");
  assert.equal(matchModelToTier("jonprompter/rechly-de-0.5b:latest"), "0.5b");

  assert.equal(matchModelToTier("unknown-model-xyz"), undefined);
});

test("Database store defaults and validation support multi-tier model configuration", () => {
  const defaults = getDefaultStore();
  assert.equal(defaults.aiSettings.active_provider, "ollama");
  assert.equal(defaults.aiSettings.selected_tier, "2b");
  assert.equal(defaults.aiSettings.ollama_model, "jonprompter/rechly-v6-2b");
  assert.equal(defaults.aiSettings.featured_model, "jonprompter/rechly-v6-2b");
  assert.equal(defaults.aiSettings.ollama_url, "https://ollama.com/jonprompter/rechly-v6-2b");
  assert.equal(defaults.aiSettings.hf_url, "https://huggingface.co/jonprompter/rechly-v6-2b");
  assert.equal(FEATURED_MODEL, "jonprompter/rechly-v6-2b");

  // validateStore accepts valid selected_tier
  const validated = validateStore(defaults);
  assert.equal(validated.aiSettings.selected_tier, "2b");

  // Vaults that already use 3B stay valid
  const validated3 = validateStore({
    ...defaults,
    aiSettings: {
      ...defaults.aiSettings,
      selected_tier: "3b",
      ollama_model: "jonprompter/rechly-de-3b",
    },
  });
  assert.equal(validated3.aiSettings.selected_tier, "3b");

  // validateStore rejects invalid tier
  assert.throws(
    () =>
      validateStore({
        ...defaults,
        aiSettings: { ...defaults.aiSettings, selected_tier: "7b" },
      }),
    /KI-Modellstufe ungültig/
  );
});

test("Database store allows hot-switching and persisting model tiers", () => {
  const tmpDir = path.join(__dirname, "../dist/test-vault-" + Date.now());
  fs.mkdirSync(tmpDir, { recursive: true });

  const dummySecrets = {
    encrypt: (v) => Buffer.from(v).toString("base64"),
    decrypt: (v) => Buffer.from(v, "base64").toString("utf8"),
  };

  const store = new DatabaseStore(tmpDir, dummySecrets);
  store.initialize();

  const initialAi = store.getAiSettings();
  assert.equal(initialAi.selected_tier, "2b");
  assert.equal(initialAi.ollama_model, "jonprompter/rechly-v6-2b");

  // Switch to the older 3b model
  const updated3 = store.saveAiSettings({
    selected_tier: "3b",
    ollama_model: RECHLY_MODEL_FAMILY["3b"].modelIdentifier,
  });
  assert.equal(updated3.selected_tier, "3b");
  assert.equal(updated3.ollama_model, "jonprompter/rechly-de-3b");
  assert.equal(store.getAiSettings().selected_tier, "3b", "a saved 3B choice is kept");

  // An existing vault that saved 3B keeps it after reopening with the new default
  const reopened = new DatabaseStore(tmpDir, dummySecrets);
  reopened.initialize();
  assert.equal(reopened.getAiSettings().selected_tier, "3b");
  assert.equal(reopened.getAiSettings().ollama_model, "jonprompter/rechly-de-3b");
  reopened.close?.();

  // Switch to 0.5b tier
  const updated05 = store.saveAiSettings({
    selected_tier: "0.5b",
    ollama_model: RECHLY_MODEL_FAMILY["0.5b"].modelIdentifier,
  });
  assert.equal(updated05.selected_tier, "0.5b");
  assert.equal(updated05.ollama_model, "jonprompter/rechly-de-0.5b");

  // Verify reload from database retains the tier
  const reloaded = store.getAiSettings();
  assert.equal(reloaded.selected_tier, "0.5b");
  assert.equal(reloaded.ollama_model, "jonprompter/rechly-de-0.5b");

  // Clean up
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

test("Ollama API mock: check tags, pull streaming progress with percent, and delete model", async () => {
  const http = require("node:http");
  const { checkOllama, pullOllamaModel, deleteOllamaModel } = require("../out/ai");

  let receivedDeleteModel = null;

  // Spin up a mock Ollama HTTP server
  const server = http.createServer((req, res) => {
    if (req.url === "/api/tags" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          models: [
            { name: "jonprompter/rechly-de-3b:latest" },
            { name: "jonprompter/rechly-de-0.5b" },
          ],
        })
      );
      return;
    }

    if (req.url === "/api/pull" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      // Stream 3 progress steps
      res.write(
        JSON.stringify({
          status: "downloading",
          completed: 0,
          total: 1000,
        }) + "\n"
      );
      res.write(
        JSON.stringify({
          status: "downloading",
          completed: 500,
          total: 1000,
        }) + "\n"
      );
      res.write(
        JSON.stringify({
          status: "success",
          completed: 1000,
          total: 1000,
        }) + "\n"
      );
      res.end();
      return;
    }

    if (req.url === "/api/delete" && req.method === "DELETE") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body);
          receivedDeleteModel = parsed.model;
        } catch {}
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "success" }));
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const mockHost = `http://127.0.0.1:${port}`;

  try {
    // 1. checkOllama returns installed tiers
    const status = await checkOllama(mockHost);
    assert.equal(status.connected, true);
    assert.equal(status.installedTiers["2b"], false);
    assert.equal(status.installedTiers["3b"], true);
    assert.equal(status.installedTiers["1.5b"], false);
    assert.equal(status.installedTiers["0.5b"], true);
    assert.equal(status.activeTier, "3b");

    // 2. pullOllamaModel streams progress with percent
    const progressUpdates = [];
    const pullResult = await pullOllamaModel(
      mockHost,
      "jonprompter/rechly-v6-2b",
      (p) => progressUpdates.push(p)
    );
    assert.equal(pullResult.success, true);
    assert.equal(progressUpdates.length, 3);
    assert.equal(progressUpdates[0].percent, 0);
    assert.equal(progressUpdates[1].percent, 50);
    assert.equal(progressUpdates[2].percent, 100);

    // 3. deleteOllamaModel calls /api/delete
    const deleteResult = await deleteOllamaModel(
      mockHost,
      "jonprompter/rechly-de-0.5b"
    );
    assert.equal(deleteResult.success, true);
    assert.equal(receivedDeleteModel, "jonprompter/rechly-de-0.5b");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Ollama draft request turns thinking off and uses the JSON answer", async () => {
  const http = require("node:http");
  const { parseInvoiceDraft } = require("../out/ai");
  let received = null;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received = { url: req.url, body: JSON.parse(body) };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        response: JSON.stringify({
          client_id: null, client_name: "Musterfirma GmbH", due_days: 14, payment_terms: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
          items: [{ description: "Webdesign", quantity: 2, unit_of_measure: "Stunde", price: 80, tax_rate_percent: 19 }],
        }),
      }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const host = `http://127.0.0.1:${server.address().port}`;
    const result = await parseInvoiceDraft("2 Stunden Webdesign für Musterfirma GmbH", [], false, {
      active_provider: "ollama", ollama_host: host, ollama_model: "jonprompter/rechly-v6-2b",
    });
    assert.equal(received.url, "/api/generate");
    assert.equal(received.body.think, false);
    assert.equal(received.body.stream, false);
    assert.equal(received.body.format, "json");
    assert.equal(received.body.model, "jonprompter/rechly-v6-2b");
    assert.equal(result.source, "ollama");
    assert.equal(result.parsed.items[0].description, "Webdesign");
    const discount = await parseInvoiceDraft("2 Stunden Webdesign, zahlbar in 14 Tagen mit 2% Skonto", [], false, {
      active_provider: "ollama", ollama_host: host, ollama_model: "jonprompter/rechly-v6-2b",
    });
    const { payment_terms, due_days, skonto_percent, skonto_days } = discount.parsed;
    assert.deepEqual(
      { payment_terms, due_days, skonto_percent, skonto_days },
      { payment_terms: "Zahlbar innerhalb von 14 Tagen.", due_days: 14, skonto_percent: 2, skonto_days: 14 },
      "an agreed discount is never lost: it goes into its own fields",
    );
  } finally {
    server.close();
  }
});
