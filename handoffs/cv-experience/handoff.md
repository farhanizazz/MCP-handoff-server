# Career & Project Experience Notes (Quantified CV Bank)

This handoff project stores verified, result-based metrics, CV bullet drafts, and supporting UX/engineering evidence across Farhan Izzuddin Az Zufar's projects for tailoring CVs, portfolios, and interview answers.

---

## 1. RAT-SET-GO

- **Context**: Apple Developer Academy @ Infinite Learning · Batam
- **Timeline**: Sep 2026 – Dec 2026
- **Role**: iOS Developer & UX Researcher
- **Stack**: SwiftUI, SpriteKit, Vision, GitHub, AI-Assisted Coding Tools

### Verified Quantified CV Bullets
- "Built 4 core gameplay screens in 2 weeks using AI-assisted coding tools, reviewing 10+ PRs/commits to keep team deployments stable."
- "Validated gameplay with 5 testers/children, surfacing 5 UX blind spots resolved before TestFlight/App Store release."

### The 5 UX Blind Spots Surfaced & Resolved

#### 1. Unclear Shuffle Movement Cues (Jumping / Single-Foot Kicking Instead of Full-Body Shuffle)
- **User's Core Note**: The instructions in the app were not clear enough. The team expected children to "shuffle" around laterally to hit the rats, but because of the visual cues provided, children jumped around instead of shuffling. After diagnosing why, the team reworked the illustration so users understood the intended movement more clearly.
- **Usability Board Field Notes (SHUFFLE)**:
  - Children did not know how far back to step (`"mereka tidak paham harus sejauh apa mundurnya"`), and real testing spaces often had limited room and obstacles despite needing an obstacle-free play area.
  - Because the static tutorial showed a foot positioned above a rat, children thought they had to kick forward (`"tendang kedepan"`).
  - Children moved only one foot to stomp the rat and immediately returned to the center, instead of shuffling their entire body left and right across the lanes.
- **Resolution**: Reworked the movement illustration and visual cues (moving from ambiguous static imagery toward clearer movement cues/animation) so children understood the intended shuffle motion immediately.

#### 2. Directional Punch Mechanics & Tutorial Sequencing
- **User's Core Note**: In the Punch game, children did not immediately understand that rats had to be hit from the direction they were coming from, so the team built an interactive tutorial to teach directional hitting directly.
- **Usability Board Field Notes (PUNCH)**:
  - Children impulsively punched straight ahead (`jab`) during the tutorial; the first tutorial prompt asked for a right hook, and it took roughly 5 seconds for children to notice they had to hit from the right.
  - Tutorial sequence felt backwards: started with right hook, left hook, uppercut, then jab (should introduce `jab` first before hooks and uppercuts).
  - Children were confused about *how* hard or wide to punch at first (`"anak bingung harus nonjok segimana?"`), though once they successfully landed their first hit, they understood the pose and stopped second-guessing.
- **Resolution**: Built an interactive tutorial to explain directional punches step-by-step, aligning progression from simpler, more intuitive hits (`jab`) before hooks and uppercuts.

#### 3. Onboarding Copy, Challenge Labels & Visual Hierarchy for Children
- **Usability Board Field Notes (`Pilih Tantanganmu` & Setup Screen)**:
  - Children were somewhat confused by the abstract challenge titles `Rebut Keju` and `Lindungi Keju` without immediate visual cues indicating hand-punching vs. foot/leg movement.
  - On the setup screen (`"Taruh perangkatmu lalu mundur"`), children did not understand the word `"perangkat"` (device).
  - Instruction text lacked prominence and contrast against the background (recommended centering with a contrasting background/color).
  - The `"Lanjut"` button was too small, and the static setup illustration was hard for children to understand (flagged to replace with animation).
- **Resolution**: Simplified child-friendly phrasing, centered high-contrast instructions, enlarged primary navigation controls (`Lanjut`), and prioritized replacing static setup graphics with animation plus clearer hand/foot icons on challenge cards.

#### 4. Camera Framing, Dual-Overlay Clutter & Distance Readability (`MASUK KE AREA`)
- **Usability Board Field Notes (Camera Setup & In-Game HUD)**:
  - The framing overlay did not visually depict that hands must stay visible inside the camera frame.
  - Children were unsure whether to stand or sit and did not know the correct starting stance.
  - Overlapping text appeared simultaneously (`"MASUK KE AREA"` + `"Aku tidak bisa melihat kepalamu"`), competing for attention.
  - Top-edge instruction banners were too small and verbose to read from standing distance; children skipped reading the top instructions and jumped straight into action.
- **Resolution**: Removed the redundant `"MASUK KE AREA"` banner, enlarged the critical framing prompt (`"Aku tidak bisa melihat kepalamu"`), and clarified standing/hand-in-frame positioning cues for readability from a distance.

#### 5. Low-Light Vision Tracking Instability & Depth Perception
- **Usability Board Field Notes (Environment & Tracking)**:
  - Most real-world child test sessions happened in dim lighting (`remang-remang`), and the team had not yet determined the minimum ambient lighting threshold.
  - Dim lighting caused Vision glove-tracking to flicker (`kedap-kedip`), making punches miss unpredictably.
  - When hits failed to register, children tried swinging slowly and fast, and spontaneously stepped closer to the screen trying to reach the rats.
- **Resolution / Mitigations (Design & Technical Notes from Sticky Notes)**:
  - *Design*: Communicate that the app works better in a well-lit environment, and note that it works well extended to a larger screen.
  - *Technical follow-ups tracked*: Ambient light detection check inside the game, camera low-light mode investigation, and in-game screen ring-light option.

### Positive Usability Signal
- Once tracking worked reliably and children landed hits on the rats, they laughed, snapped into proper stance, and gave enthusiastic positive feedback (`"seru kalo gak ngebug, apalagi pas tikusnya kena"`, `"banyak respon positif katanya seru setelah mencoba"`).

---

## Next Projects Queue
- [ ] Dolan (Jul – Aug 2026)
- [ ] Genjreng (May – Jul 2026)
- [ ] KawanSehat (Mar 2026)
- [ ] PT. Venturo Pro Indonesia (Jan – Jul 2025)
- [ ] PT. Mitra Informatika (Jan – Jun 2024)
- [ ] StyleStash (2024)
- [ ] KelolaKos (Independent)
- [ ] SCALE Exchange Program Facilitator
