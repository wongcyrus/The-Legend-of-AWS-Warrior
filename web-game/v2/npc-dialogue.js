export const NPC_PERSONAS = {
  "village:Village keeper": {
    name: "Village keeper",
    title: "Elder of Cloudhaven Village",
    region: "Cloudlands Village",
    greeting: "Welcome back to Cloudhaven, Warrior. The central beacon keeps watch over every stack and key.",
    visitedGreeting: "The Cloudhaven stone under my care already shines green with your victory.",
    smallTalk: [
      "Cloudhaven Village restores one timber-and-stone building for every AWS mission you pass—six passes rebuild the heart of town.",
      "Exam Tip: IAM follows least privilege and explicit Deny wins over Allow—check resource policies and SCPs before assuming a role is open.",
      "Notice how each AWS building icon around the plaza teaches a service and offers Voice Practice for +5 to +15 MP.",
      "Rumour says three hidden supply caches sit beyond the plaza—one hides down a narrow footpath northwest in the Whispering Forest.",
    ],
    ambientLines: [
      "Every passed lab rebuilds Cloudhaven.",
      "Talk to guides across all four realms!",
      "Need MP? Practice an AWS landmark!",
    ],
  },
  "village:Forest watcher": {
    name: "Forest watcher",
    title: "warden of Whispering Forest",
    region: "Whispering Forest",
    greeting: "Keep your shield ready among the pines. Treants patrol close to the timberline.",
    visitedGreeting: "My woodland watch is complete for now—venture toward the mountain or desert gates next!",
    smallTalk: [
      "Whispering Forest hides the Smuggler's Cache deep down the western forest trail—follow the mossy clearing around x:-110, z:-48.",
      "Exam Tip: Keep Amazon S3 buckets private with Block Public Access, and use CloudFront OAC when serving static assets securely.",
      "Hold R right as an enemy swings for a Perfect Parry—you will stagger the attacker and restore stamina.",
      "The northwest road leads straight to the Frostpeak Highlands gate. Pack frost resistance and full HP.",
    ],
    ambientLines: [
      "Stay sharp beneath the pines.",
      "A secret path winds northwest...",
      "Block with R just before impact!",
    ],
  },
  "village:Lake guardian": {
    name: "Lake guardian",
    title: "Keeper of Mirrorwater Crossing",
    region: "Mirrorwater Lake",
    greeting: "The wooden bridge spans Mirrorwater cleanly, though Giant Crabs stalk the eastern banks.",
    visitedGreeting: "You proved your cloudcraft by the lake already. Seek another golden marker further afield!",
    smallTalk: [
      "Across the timber bridge on the far shore waits Mirrorwater Cache—worth checking once you clear the crabs.",
      "Exam Tip: For decouple-and-buffer architectures, Amazon SQS standard queues scale virtually infinitely; use FIFO queues only when strict ordering matters.",
      "Cloud Arts 3–7 each trigger distinct powers; selecting two, three, or four unlocks named Anime × AWS Combo Arts.",
      "South of the plaza lies the Forgotten Vault gate—dark corridors and narrow stone chokepoints await.",
    ],
    ambientLines: [
      "Quiet waters hide patient claws.",
      "Cross the bridge for Mirrorwater Cache.",
      "Combine Cloud Arts [3-7] for combos!",
    ],
  },
  "village:Ruins scholar": {
    name: "Ruins scholar",
    title: "Chronicler of The Crystal Ruins",
    region: "The Crystal Ruins",
    greeting: "Ancient walls frame the Crystal Ruins—solid stone blocks both fireballs and enemy sightlines.",
    visitedGreeting: "You have already deciphered my ruin scrolls. Seek sages in the Highlands, Desert, or Vault!",
    smallTalk: [
      "Watch the ruined masonry to the northeast: the Crystal Warden guards his court at the edge of town, while Scholar's Cache rests at the ruins' corner.",
      "Exam Tip: Amazon DynamoDB single-digit millisecond reads require good partition key cardinality to avoid hot partitions.",
      "Even when a mission check fails, your active quest stays saved—read the S3 pytest report inside the game, fix AWS resources, and slay any monster to regrade.",
      "The northeast desert road leads through Sunspire Gate into scorching dunes.",
    ],
    ambientLines: [
      "Beware the Crystal Warden ahead!",
      "Walls block spells and monster sights.",
      "Failed checks keep your mission saved.",
    ],
  },
  "mountains:Mountain ranger": {
    name: "Mountain ranger",
    title: "Pathfinder of Frostpeak Pass",
    region: "Frostpeak Highlands",
    greeting: "Crisp highland air! Mind the chilled blows up here—they slow your stride if they land.",
    visitedGreeting: "Our mountain pass mission is settled. Hike deeper to Glacier architect or Frostpeak sage if they glow golden!",
    smallTalk: [
      "Notice the Tailwind rushing across parts of Frostpeak Highlands? It boosts your movement speed by 20% while navigating open ridges.",
      "Exam Tip: Auto Scaling Groups paired with Application Load Balancers automatically shift traffic away from unhealthy EC2 targets across Availability Zones.",
      "Dodge with Q to slip cleanly through heavy swings and icy shockwaves without taking chip damage.",
      "When fighting fast packs, tap 1 for Sword reach or 2 for heavy Axe cleave.",
    ],
    ambientLines: [
      "The Tailwind hastens brave hikers!",
      "Avoid chilled strikes with Q dodge!",
      "Climb north toward the high ridge.",
    ],
  },
  "mountains:Glacier architect": {
    name: "Glacier architect",
    title: "Builder of Immutable Peaks",
    region: "Frostpeak Highlands",
    greeting: "High-altitude infrastructure must survive sudden freezes—design with multiple Availability Zones in mind.",
    visitedGreeting: "My ridge blueprint is complete! Continue north to the Frostpeak sage or return to Cloudlands.",
    smallTalk: [
      "Always inspect CloudFormation event logs carefully if a setup stack fails—you can reset a stalled task right from Mission Details.",
      "Exam Tip: Elasticache (Valkey/Redis) sits in front of RDS to offload read-heavy workloads with sub-millisecond in-memory latency.",
      "Every completed mission permanently increases your Max HP (+20, up to 300) and Power (+5, up to 150)—real RPG progression alongside real AWS labs.",
      "Keep an eye out for an orange SUPER MONSTER nameplate near the northern cliffs—the Frostpeak Titan packs a glacial shockwave.",
    ],
    ambientLines: [
      "Multi-AZ survives mountain storms!",
      "Frostpeak Titan prowls the cliffs...",
      "Each mission grants +20 Max HP!",
    ],
  },
  "mountains:Frostpeak sage": {
    name: "Frostpeak sage",
    title: "Oracle of the Summit Ridge",
    region: "Frostpeak Highlands",
    greeting: "Few warriors climb this far north. Up here the Frostpeak Titan tests both steel and architecture.",
    visitedGreeting: "The summit blesses you, Warrior. Seek other lands until every guide across all four realms is satisfied!",
    smallTalk: [
      "Look closely at orange SUPER MONSTER nameplates—defeating one is a true test of blocking, dodging, and Combo Arts.",
      "Exam Tip: VPC Endpoints (Gateway for S3/DynamoDB, Interface via PrivateLink) let private subnets reach AWS services without traversing the public internet.",
      "Have 87 MP saved? Selecting all five Cloud Arts ([3]+[4]+[5]+[6]+[7]) unlocks Global Deployment or Hyperscale Rumbling!",
      "Press T near the southern highland gate or click Return to village anytime you need Cloudhaven's sanctuary.",
    ],
    ambientLines: [
      "Summit winds carry deep wisdom.",
      "Try all 5 Cloud Arts at 87 MP!",
      "The Frostpeak Titan hits hard!",
    ],
  },
  "desert:Desert wayfinder": {
    name: "Desert wayfinder",
    title: "Scout of Sunspire Gate",
    region: "Sunspire Desert",
    greeting: "Step lightly on the dunes, Warrior. Wyverns and desert raiders spot travelers from afar.",
    visitedGreeting: "Your work at the desert gate is recorded in emerald. Seek the Oasis cartographer further inward!",
    smallTalk: [
      "Heading deeper into the dunes will bring you to Sunspire Oasis—stand near its waters to regenerate +4 HP per second.",
      "Exam Tip: Amazon CloudFront caches static objects at edge locations worldwide, slashing latency even across distant continents.",
      "Remember to check the top-right AWS session pill before long labs—AWS Academy Learner Lab tokens expire every 4 hours.",
      "Wyvern spikes fly fast across open sand; keep moving sideways or hold R to block.",
    ],
    ambientLines: [
      "Seek the Oasis to restore HP!",
      "Mind the 4-hour AWS Lab timer.",
      "Sidestep fast dune projectiles!",
    ],
  },
  "desert:Oasis cartographer": {
    name: "Oasis cartographer",
    title: "Surveyor of the Shifting Sands",
    region: "Sunspire Desert",
    greeting: "Rest beside these waters before charting the northern ruins—Sunspire Oasis mends weary blades.",
    visitedGreeting: "This oasis survey is complete! Continue north toward the Sunspire oracle or try the Forgotten Vault.",
    smallTalk: [
      "Exam Tip: Amazon Route 53 failover and latency routing policies direct users seamlessly to healthy regional endpoints.",
      "Use Shift + Scroll or C / V to cycle weapons and shields mid-hunt without opening a menu.",
      "Even after finishing a guide's mission, come back anytime for AWS tips or route directions across the four realms.",
      "Rumour has it the Sunspire Overlord fires a 3-way spike volley deeper north—don't facetank all three bolts at once!",
    ],
    ambientLines: [
      "Oasis waters soothe +4 HP/s.",
      "Cycle gear quickly with C and V.",
      "Watch out for 3-way spike volleys!",
    ],
  },
  "desert:Sunspire oracle": {
    name: "Sunspire oracle",
    title: "Seer of the Solar Monolith",
    region: "Sunspire Desert",
    greeting: "Under blazing sun nothing stays hidden—your AWS account state speaks truth during grading.",
    visitedGreeting: "The Solar Monolith remembers your triumph. Carry the torch onward to unvisited guides!",
    smallTalk: [
      "Exam Tip: AWS CloudTrail records API calls for governance and auditing, while Amazon CloudWatch monitors metrics, logs, and alarms.",
      "When tests check CloudFormation or S3 buckets in your account, verify you created resources in the expected AWS region.",
      "A +20 MP bonus drops once for every mission you pass—combine Voice Practice and missions to charge your Ultimate!",
      "No unvisited desert guides left? Return to Cloudhaven and step south into the Forgotten Vault.",
    ],
    ambientLines: [
      "Verify your AWS region carefully!",
      "Every mission gives +20 MP once.",
      "The Sunspire Overlord lurks nearby.",
    ],
  },
  "dungeon:Vault scholar": {
    name: "Vault scholar",
    title: "Archivist of the Nine Chambers",
    region: "Forgotten Vault",
    greeting: "Keep close to stone corners inside the Vault—undead and Void Stalkers ambush down intersections.",
    visitedGreeting: "The entrance archive is complete. Venture deeper into the central chamber toward the Archive sentinel!",
    smallTalk: [
      "The Vault's nine-room stone grid makes AoE spells and corner peeks especially effective—use walls to break ranged line-of-sight.",
      "Exam Tip: AWS KMS handles cryptographic keys; enable automatic key rotation and enforce least-privilege key policies.",
      "At the heart of this dungeon lies Compute Overclock (+20% melee attack speed)—great for tearing through tough foes.",
      "If you ever fall in combat down here, you will automatically revive back in Cloudhaven Village with full HP and your active quest intact.",
    ],
    ambientLines: [
      "Corner walls shield against ambushes.",
      "Compute Overclock speeds strikes!",
      "Central chamber boosts attack speed.",
    ],
  },
  "dungeon:Archive sentinel": {
    name: "Archive sentinel",
    title: "Guardian of the Central Core",
    region: "Forgotten Vault",
    greeting: "Feel the Compute Overclock humming through this chamber? Your strikes land 20% faster near the core!",
    visitedGreeting: "The Central Core logs your completion in emerald. Push north to the Sanctum keeper!",
    smallTalk: [
      "Exam Tip: Step Functions orchestrate serverless microservices with built-in retries, catch blocks, and visual state transitions.",
      "This game's own grading pipeline uses AWS Lambda Durable Execution + CloudFormation zero-cost polling waits behind the scenes!",
      "Watch the northern corridor—Vault Nightlord uses Shadow Step to ambush intruders.",
      "Remember you can click any AWS code snippet chip inside Mission Details to copy exact resource names with one click.",
    ],
    ambientLines: [
      "Feel the +20% Compute Overclock!",
      "Click instruction chips to copy!",
      "Vault Nightlord stalks north...",
    ],
  },
  "dungeon:Sanctum keeper": {
    name: "Sanctum keeper",
    title: "Warden of the Deep Sanctum",
    region: "Forgotten Vault",
    greeting: "You reached the deepest chamber of the Forgotten Vault. Only resilient architectures endure down here.",
    visitedGreeting: "All deep sanctum trials under my watch are cleared—explore remaining guides across the Cloudlands!",
    smallTalk: [
      "Exam Tip: For disaster recovery, weigh RPO vs RTO across Backup & Restore, Pilot Light, Warm Standby, and Multi-Site Active/Active.",
      "Complete missions with all 13 unique guides across the four realms, and every marker resets cleanly for your next cycle.",
      "Try pairing CloudWatch Omniscience [5]+[6] with Aurora Excalibur or EKS Susanoo against the Nightlord.",
      "Proud of your score? Open My Marks in the top bar anytime to inspect passed labs, Voice Scores, and S3 pytest reports.",
    ],
    ambientLines: [
      "Check My Marks for S3 reports!",
      "Visit all 22 guides to reset cycle.",
      "Resilient systems endure deepest!",
    ],
  },
  "citadel:Citadel warden": {
    name: "Citadel warden",
    title: "Gatekeeper of Least Privilege",
    region: "IAM Citadel",
    greeting: "Welcome to the IAM Citadel. Every gate here obeys least privilege—who are you, and what do you need?",
    visitedGreeting: "Your Citadel gate pass is recorded in emerald. Speak with the Policy scribe inside the courtyard!",
    smallTalk: [
      "Exam Tip: Prefer IAM roles and temporary STS credentials over long-lived access keys wherever possible.",
      "Explicit Deny in an IAM policy always overrides every Allow across identity, resource, and SCP layers.",
      "Use IAM Access Analyzer to spot external sharing on S3 buckets, KMS keys, and IAM roles automatically.",
      "Notice the stone bastions—each one guards a core AWS security and identity service!",
    ],
    ambientLines: [
      "Least privilege guards every gate!",
      "Explicit Deny always wins.",
      "Check IAM Access Analyzer.",
    ],
  },
  "citadel:Policy scribe": {
    name: "Policy scribe",
    title: "Keeper of Service Control Policies",
    region: "IAM Citadel",
    greeting: "Words bind cloud kingdoms tighter than steel. Let's review your policies before the Citadel Warden strikes!",
    visitedGreeting: "Your policy task is sealed for this cycle. Head north to meet the Vault sentinel.",
    smallTalk: [
      "Exam Tip: AWS Organizations SCPs set maximum permission guardrails for member accounts—they never grant permissions on their own.",
      "Use permission boundaries to safely delegate role creation to developers without privilege escalation.",
      "Always test IAM policies with the Policy Simulator before attaching them to production workloads.",
      "Group related conditions with aws:PrincipalOrgID to keep cross-account trust policies tight.",
    ],
    ambientLines: [
      "SCPs define max guardrails.",
      "Always test with Policy Simulator!",
      "Keep trust policies tight.",
    ],
  },
  "citadel:Vault sentinel": {
    name: "Vault sentinel",
    title: "Protector of Keys & Secrets",
    region: "IAM Citadel",
    greeting: "Secrets belong in managed vaults, never in source code. Ready for your next security trial?",
    visitedGreeting: "This bastion recognizes your mastery. Venture out to Bedrock Foundry or Edge Archipelago next!",
    smallTalk: [
      "Exam Tip: AWS KMS handles cryptographic keys with CloudTrail auditing; Secrets Manager adds automatic credential rotation.",
      "Enable GuardDuty and Security Hub to continuously monitor anomalies and compliance findings across accounts.",
      "Amazon Cognito Managed Login v2 supports OAuth 2.0 PKCE S256 and WebAuthn Passkeys without custom auth servers.",
      "Watch for the Citadel Warden elite patrolling the northern bastion!",
    ],
    ambientLines: [
      "Never hardcode secrets in Git!",
      "KMS audits every key use.",
      "Citadel Warden patrols north!",
    ],
  },
  "foundry:Model architect": {
    name: "Model architect",
    title: "Lead of the Bedrock Foundry",
    region: "Bedrock Foundry",
    greeting: "You stand inside the Bedrock Foundry, where foundation models and autonomous agents are forged!",
    visitedGreeting: "Foundry bay telemetry marks your mission complete. Visit the Agent smith deeper inside!",
    smallTalk: [
      "Exam Tip: Amazon Bedrock gives serverless API access to foundation models with IAM, Guardrails, and PrivateLink—no GPU servers to manage.",
      "Use Knowledge Bases for managed RAG pipelines backed by embeddings and vector stores.",
      "Prompt caching cuts repeated system-prompt and tool-definition input costs dramatically on long multi-turn agent loops.",
      "Explore the glowing station bays around you to discover 42 AI, ML, and Quantum AWS services!",
    ],
    ambientLines: [
      "Serverless AI via Bedrock!",
      "Prompt caching saves big costs.",
      "42 AI/ML landmarks await here!",
    ],
  },
  "foundry:Agent smith": {
    name: "Agent smith",
    title: "Forger of Autonomous Workflows",
    region: "Bedrock Foundry",
    greeting: "Tools, structured outputs, and fail-fast loops turn chat models into reliable cloud engineers.",
    visitedGreeting: "Your agent run is logged in emerald. Proceed north to consult the Inference keeper!",
    smallTalk: [
      "Exam Tip: Always validate tool outputs and enforce strict schemas when building autonomous AI agents.",
      "Amazon Bedrock Guardrails filter harmful content, PII, and prompt injections before they reach your model or users.",
      "Separate your AI inference account from your verification sandbox account to minimize blast radius.",
      "Every glowing station screen in this Foundry was built from modular Kenney CC0 space-station kits!",
    ],
    ambientLines: [
      "Validate every agent tool call!",
      "Add Guardrails for safety.",
      "Isolate AI and sandbox accounts.",
    ],
  },
  "foundry:Inference keeper": {
    name: "Inference keeper",
    title: "Guardian of Token Economics",
    region: "Bedrock Foundry",
    greeting: "Fast models matter—knowing your exact token economics matters even more. Ready for a Foundry mission?",
    visitedGreeting: "Inference logs confirm your pass! Try Cloudlands Village portals to explore other biomes.",
    smallTalk: [
      "Exam Tip: Track input, output, cache-read, and cache-write tokens separately when reconciling Bedrock costs with Cost Explorer.",
      "Route lightweight classification or idea tasks to smaller fast models, and reserve flagship reasoning models for complex synthesis.",
      "Beware of silent pricing fallbacks—always fail fast on missing SKUs so FinOps dashboards stay trustworthy.",
      "Keep an eye out for the Foundry Colossus elite patrolling the far bay!",
    ],
    ambientLines: [
      "Track cache read/write tokens!",
      "Right-size models per task.",
      "Foundry Colossus guards the bay!",
    ],
  },
  "archipelago:Harbor captain": {
    name: "Harbor captain",
    title: "Master of Edge Archipelago",
    region: "Edge Archipelago",
    greeting: "Ahoy, Warrior! Welcome to Edge Archipelago—where low-latency delivery meets the open sea!",
    visitedGreeting: "Your harbor manifest is stamped in emerald. Follow the boardwalk north to the Edge navigator!",
    smallTalk: [
      "Exam Tip: Amazon CloudFront caches static and dynamic content at edge locations worldwide, slashing origin load and latency.",
      "Pair CloudFront with Origin Access Control (OAC) so your S3 buckets stay completely private.",
      "Choose Price Class 100 or 200 to optimize edge delivery costs when your audience is concentrated in specific regions.",
      "Those galleons offshore represent global edge PoPs keeping traffic fast for every player!",
    ],
    ambientLines: [
      "Cache at the edge with CloudFront!",
      "Keep S3 private using OAC.",
      "Ahoy! Explore all 35 edge signs!",
    ],
  },
  "archipelago:Edge navigator": {
    name: "Edge navigator",
    title: "Chartmaker of Global Traffic",
    region: "Edge Archipelago",
    greeting: "Route 53 charts the seas while Global Accelerator steers traffic across the AWS backbone!",
    visitedGreeting: "Smooth sailing—your navigator trial is cleared. Speak with the Stream courier up ahead!",
    smallTalk: [
      "Exam Tip: Use Route 53 latency-based or geolocation routing for DNS-level decisions, and Global Accelerator for static anycast IPs over TCP/UDP.",
      "AWS Direct Connect provides dedicated private fiber between on-premises data centers and AWS for predictable throughput.",
      "Amazon API Gateway sits cleanly behind CloudFront for managed throttling, CORS, and Cognito JWT authorization.",
      "Notice the palm-lined sandbars and coastal watchtowers—zero extra FPS cost thanks to GPU instancing!",
    ],
    ambientLines: [
      "Chart routes with Route 53!",
      "Global Accelerator = anycast IP.",
      "GPU instancing keeps FPS smooth!",
    ],
  },
  "archipelago:Stream courier": {
    name: "Stream courier",
    title: "Herald of Media & Satellite",
    region: "Edge Archipelago",
    greeting: "From live video streams to orbital ground stations, every packet finds its shore here!",
    visitedGreeting: "All Edge Archipelago messages are delivered. Return to Cloudlands to pick your next realm!",
    smallTalk: [
      "Exam Tip: AWS Elemental MediaConvert handles file-based video transcoding, while MediaLive powers real-time broadcast pipelines.",
      "AWS Ground Station lets you downlink satellite data straight into EC2 or S3 without building physical antennas.",
      "Use presigned S3 URLs with short TTLs when delivering private media or reports to browser clients.",
      "Beware the Archipelago Kraken elite lurking near the outer reef!",
    ],
    ambientLines: [
      "Use presigned URLs for media!",
      "Ground Station meets the cloud.",
      "Archipelago Kraken lurks north!",
    ],
  },
};

export function guidePersonaKey(mapId, guideName) {
  return `${String(mapId || "village")}:${String(guideName || "Guide")}`;
}

export function getNpcPersona(mapId, guideName) {
  const key = guidePersonaKey(mapId, guideName);
  if (Object.hasOwn(NPC_PERSONAS, key)) return NPC_PERSONAS[key];
  const fallbackName = String(guideName || "Guide");
  return {
    name: fallbackName,
    title: "Cloudlands Guide",
    region: String(mapId || "Cloudlands"),
    greeting: `Greetings, Warrior. ${fallbackName} stands ready to guide your AWS journey.`,
    visitedGreeting: `${fallbackName} has already entrusted you with a mission this cycle.`,
    smallTalk: [
      "Approach any golden marker guide across the four realms and press G to accept a new AWS mission.",
      "Complete missions to restore Cloudhaven buildings, earn +20 Max HP, +5 Power, and +20 MP!",
    ],
    ambientLines: [
      "Press G nearby to converse!",
      "Golden markers offer new tasks.",
    ],
  };
}

export function formatShortMinutes(seconds) {
  const secs = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins}m`;
}

export function buildContextGreeting(persona, context = {}) {
  if (context.visited) {
    if (context.cooldownMinutes > 0 && context.routeHint) {
      const hint = `${context.routeHint.charAt(0).toLowerCase()}${context.routeHint.slice(1)}`;
      return `${persona.visitedGreeting} Come back in ~${context.cooldownMinutes}m, or ${hint}`;
    }
    if (context.routeHint) {
      return `${persona.visitedGreeting} ${context.routeHint}`;
    }
    return persona.visitedGreeting;
  }

  const base = persona.greeting;
  if (!context.hasKey) {
    return `${base} Set your API key in Account & Keys when you are ready for AWS labs—or stay and chat!`;
  }
  if (context.awsStatus === "expired") {
    return `${base} Your 4-hour AWS Academy credentials have expired—refresh them in Account & Keys before starting a lab.`;
  }
  if (context.awsStatus === "missing") {
    return `${base} Remember to paste your AWS Academy credentials in Account & Keys before starting a lab.`;
  }
  if (Number.isFinite(context.awsRemainingSeconds) && context.awsRemainingSeconds > 0 && context.awsRemainingSeconds <= 1800) {
    return `${base} Heads up: ~${formatShortMinutes(context.awsRemainingSeconds)} left on your Learner Lab timer.`;
  }
  if (context.hasQuest) {
    const label = context.questTitle || context.questName || "your active mission";
    if (context.lastFailed) {
      return `${base} Your mission (${label}) needs a fix—check the S3 report in Mission Details, then slay a monster to regrade.`;
    }
    return `${base} Complete ${label}, then defeat any monster to trigger grading!`;
  }
  if (Number.isFinite(context.hpRatio) && context.hpRatio > 0 && context.hpRatio <= 0.4) {
    return `${base} You look wounded—hold R to block, heal at Sunspire Oasis, or return to Cloudhaven.`;
  }
  if (Number.isFinite(context.mp) && context.mp >= 87) {
    return `${base} With ${context.mp} MP charged, you can unleash a 5-Art Global Deployment!`;
  }
  if (Number.isFinite(context.passedCount) && context.passedCount >= 6) {
    return `${base} All six Cloudhaven plaza buildings stand restored from your ${context.passedCount} passed missions!`;
  }
  return base;
}

export function pickSmallTalkLine(mapId, guideName, index = 0) {
  const persona = getNpcPersona(mapId, guideName);
  const pool = persona.smallTalk || [];
  if (!pool.length) return persona.greeting;
  const safeIdx = Math.abs(Math.trunc(Number(index) || 0)) % pool.length;
  return pool[safeIdx];
}

export function pickAmbientLine(mapId, guideName, { visited = false, hasQuest = false, seed = 0 } = {}) {
  const persona = getNpcPersona(mapId, guideName);
  if (hasQuest && (Math.abs(Math.trunc(seed)) % 4 === 0)) {
    return "Defeat any monster to grade!";
  }
  if (visited && (Math.abs(Math.trunc(seed)) % 3 === 0)) {
    return "Mission done — try another guide!";
  }
  const lines = persona.ambientLines || [];
  if (!lines.length) return persona.greeting;
  const safeIdx = Math.abs(Math.trunc(Number(seed) || 0)) % lines.length;
  return lines[safeIdx];
}
