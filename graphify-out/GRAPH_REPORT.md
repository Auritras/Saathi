# Graph Report - saathi  (2026-12-12)

## Corpus Check
- 29 files · ~44,128 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: .woff2 4, (none) 2, .example 1)

## Summary
- 394 nodes · 1203 edges · 18 communities (17 shown, 1 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b230ed8d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- core.test.js
- server.js
- app.js
- enterRound
- coach.js
- toast
- save
- Saathi · speak your story, get hired for it
- aptitude-bank.js
- fullProfile
- services
- package.json
- init
- Product
- h
- startRecording
- graph.js
- sw.js

## God Nodes (most connected - your core abstractions)
1. `h()` - 34 edges
2. `HttpError` - 33 edges
3. `save()` - 32 edges
4. `routes` - 31 edges
5. `toast()` - 29 edges
6. `str()` - 22 edges
7. `chatJSON()` - 20 edges
8. `init()` - 20 edges
9. `redactPII()` - 18 edges
10. `api()` - 18 edges

## Surprising Connections (you probably didn't know these)
- `routes` --calls--> `gradeTest()`  [EXTRACTED]
  server.js → lib/aptitude.js
- `routes` --calls--> `buildProfile()`  [EXTRACTED]
  server.js → lib/career.js
- `routes` --calls--> `jobFit()`  [EXTRACTED]
  server.js → lib/career.js
- `routes` --calls--> `interviewTurn()`  [EXTRACTED]
  server.js → lib/career.js
- `routes` --calls--> `gdTurn()`  [EXTRACTED]
  server.js → lib/gd.js

## Import Cycles
- 2-file cycle: `lib/career.js -> lib/resources.js -> lib/career.js`

## Communities (18 total, 1 thin omitted)

### Community 0 - "core.test.js"
Cohesion: 0.07
Nodes (75): interviewRows(), atsScore(), BANK, buildProfile(), interviewTurn(), jobFit(), LANGS, languageRule() (+67 more)

### Community 1 - "server.js"
Cohesion: 0.07
Nodes (64): adaptBody(), adaptionConfigured(), adaptionRunAllowed(), call(), datasetStatus(), estimate(), key(), MAPPING (+56 more)

### Community 2 - "app.js"
Cohesion: 0.09
Nodes (35): apt, clipCache, clipKey(), day(), DIFF_NAMES, fetchClip(), finishApt(), fresh() (+27 more)

### Community 3 - "enterRound"
Cohesion: 0.18
Nodes (24): busy(), codeProb(), enterRound(), handsFreeCycle(), hrQ(), initCoding(), initHR(), initInterview() (+16 more)

### Community 4 - "coach.js"
Cohesion: 0.19
Nodes (18): answerDaily(), cellStats(), loadDaily(), practiceDays(), renderDaily(), renderStreak(), syncCellSoon(), bestStreak() (+10 more)

### Community 5 - "toast"
Cohesion: 0.25
Nodes (18): addTurn(), aiContinue(), closeWindow(), endGD(), firstName(), firstOr(), initGD(), initShare() (+10 more)

### Community 6 - "save"
Cohesion: 0.24
Nodes (18): buildProfile(), finishMock(), initHome(), initMock(), mockDone(), mockInterview(), mockNext(), mockOrder() (+10 more)

### Community 7 - "Saathi · speak your story, get hired for it"
Cohesion: 0.12
Nodes (14): API, Demo script (2 minutes), Deploy (free, about 5 minutes), How each sponsor is used, Practice rounds, Project layout, Run it (about 30 seconds), Saathi · speak your story, get hired for it (+6 more)

### Community 8 - "aptitude-bank.js"
Cohesion: 0.25
Nodes (11): gradeTest(), arr(), BANK, BY_ID, clampInt(), dailyQuestion(), gradeTest(), makeTest() (+3 more)

### Community 9 - "fullProfile"
Cohesion: 0.19
Nodes (15): charterMd(), download(), fullProfile(), initExport(), initFit(), initTeam(), jobTitle(), planKey() (+7 more)

### Community 10 - "services"
Cohesion: 0.14
Nodes (13): key, sync, value, services, autoDeploy, buildCommand, envVars, healthCheckPath (+5 more)

### Community 11 - "package.json"
Cohesion: 0.15
Nodes (12): description, engines, node, license, name, private, scripts, dev (+4 more)

### Community 12 - "init"
Cohesion: 0.31
Nodes (11): api(), init(), initCell(), initOutreach(), initSpeak(), refreshStatus(), renderCalls(), renderCell() (+3 more)

### Community 13 - "Product"
Cohesion: 0.20
Nodes (9): Brand Commitments, Capabilities and Constraints, Evidence on Hand, Platform, Positioning, Product, Product Principles, Product Purpose (+1 more)

### Community 14 - "h"
Cohesion: 0.42
Nodes (10): coachBlock(), countUp(), gradeCode(), h(), reduced(), renderAptResult(), renderGDResult(), reviewHR() (+2 more)

### Community 15 - "startRecording"
Cohesion: 0.70
Nodes (4): downsample(), encodeWav(), merge(), startRecording()

### Community 16 - "graph.js"
Cohesion: 0.67
Nodes (3): CAT_COLORS, el(), renderSkillGraph()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `makeTest()` connect `aptitude-bank.js` to `core.test.js`, `server.js`, `app.js`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **Should `core.test.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07083667468591286 - nodes in this community are weakly interconnected._
- **Why does `dailyQuestion()` connect `aptitude-bank.js` to `core.test.js`, `server.js`, `app.js`, `coach.js`?**
  _High betweenness centrality (0.079) - this node is a cross-community bridge._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06527682843472317 - nodes in this community are weakly interconnected._
- **Why does `routes` connect `server.js` to `aptitude-bank.js`, `core.test.js`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.08571428571428572 - nodes in this community are weakly interconnected._
- **Should `Saathi · speak your story, get hired for it` be split into smaller, more focused modules?**
  _Cohesion score 0.125 - nodes in this community are weakly interconnected._