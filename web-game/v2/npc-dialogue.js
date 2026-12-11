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
      "Visit all 13 guides to reset cycle.",
      "Resilient systems endure deepest!",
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
  const base = context.visited ? persona.visitedGreeting : persona.greeting;
  const notes = [];

  if (!context.hasKey) {
    notes.push("No API key is loaded yet—set your key in Account & Keys whenever you are ready to accept live AWS labs, or stay and chat!");
  } else if (context.awsStatus === "expired") {
    notes.push("Alert: Your 4-hour AWS Academy Learner Lab credentials appear expired—refresh them in Account & Keys before starting or grading a lab.");
  } else if (context.awsStatus === "missing") {
    notes.push("Tip: Paste your AWS Academy Learner Lab credentials in Account & Keys before tackling your next mission.");
  } else if (Number.isFinite(context.awsRemainingSeconds) && context.awsRemainingSeconds > 0 && context.awsRemainingSeconds <= 1800) {
    notes.push(`Heads up: roughly ~${formatShortMinutes(context.awsRemainingSeconds)} remains on your Learner Lab session timer.`);
  }

  if (context.hasQuest) {
    const label = context.questTitle || context.questName || "your active mission";
    if (context.lastFailed) {
      notes.push(`Your mission (${label}) needs a fix—check the S3 error log in Mission Details, adjust AWS, and defeat any monster to regrade.`);
    } else {
      notes.push(`You currently have an active mission (${label}). Defeat any monster to trigger automated grading!`);
    }
  } else if (context.visited && context.routeHint) {
    notes.push(`Next mission lead: ${context.routeHint}`);
  }

  if (Number.isFinite(context.hpRatio) && context.hpRatio > 0 && context.hpRatio <= 0.4) {
    notes.push("You look wounded! Hold R to block incoming hits, visit Sunspire Oasis to heal, or click Return to village for full HP.");
  } else if (Number.isFinite(context.mp) && context.mp >= 87) {
    notes.push(`With ${context.mp} MP charged, you have enough energy for an Ultimate 5-Art Global Deployment!`);
  } else if (Number.isFinite(context.passedCount) && context.passedCount >= 6 && notes.length === 0) {
    notes.push(`${context.passedCount} AWS missions mastered—all six Cloudhaven plaza buildings stand restored!`);
  }

  return notes.length > 0 ? `${base}\n\n${notes[0]}` : base;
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
