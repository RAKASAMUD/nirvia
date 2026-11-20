import Image from "next/image";
import { FloatingHeader } from "@/components/ui/FloatingHeader";
import { ButtonLink } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { MascotViewer } from "@/components/mascot/MascotViewer";
import s from "./landing.module.css";

const NAV = [
  { key: "how", label: "How it works", href: "#how" },
  { key: "security", label: "Security", href: "#security" },
  { key: "merchants", label: "For merchants", href: "/dashboard" },
];

// Each attack is blocked by one recorded layer (docs/evidence/attacks-status.md, docs/readme-kerangka.md section 4).
const ATTACKS: { id: string; title: string; layer: string; tone: "white" | "lime" | "green" | "muted"; note?: string }[] = [
  { id: "A1", title: "Cart exceeds the mandate cap", layer: "blocked by Escrow", tone: "white" },
  { id: "A2", title: "Merchant not registered or not active", layer: "blocked by Registry + Escrow", tone: "muted" },
  { id: "A3", title: "Attributes do not match the mandate", layer: "blocked by Escrow", tone: "white" },
  { id: "A4", title: "Old cart and nonce reused", layer: "blocked by Escrow", tone: "white" },
  {
    id: "A5",
    title: "Agent key outside the allowlist",
    layer: "blocked by x/abstractaccount",
    tone: "lime",
    note: "Tested on the production escrow.",
  },
  { id: "A6", title: "Order exceeds the agent's bond", layer: "blocked by Escrow", tone: "white" },
  { id: "A7", title: "Merchant does not ship", layer: "blocked by Escrow", tone: "white" },
  { id: "A8", title: "False dispute", layer: "blocked by Court", tone: "green" },
  { id: "A9", title: "Cart signed by another key", layer: "blocked by Escrow + client", tone: "muted" },
];

const TONE_CLASS: Record<string, string> = {
  white: "",
  lime: s.atkLime,
  green: s.atkGreen,
  muted: s.atkMuted,
};

export default function Home() {
  return (
    <>
      <FloatingHeader
        active=""
        landing
        tabs={NAV}
        wallet={
          <ButtonLink href="/mandate" variant="secondary" arrow className={s.navCta}>
            Open app
          </ButtonLink>
        }
      />

      <main>
        {/* ===== Hero ===== */}
        <section className={s.hero} aria-labelledby="hero-title">
          <div className={s.heroArt} aria-hidden="true" />
          <div className={s.heroClip} aria-hidden="true" />

          <div className={s.mobileArt}>
            <Image src="/images/hero.png" alt="" width={1376} height={768} priority sizes="(max-width: 860px) 100vw" />
          </div>

          <div className={`${s.wrap} ${s.heroText}`}>
            <h1 id="hero-title" className={s.hold}>
              <span className={s.holdWord}>HOLD</span>
              <span className={s.first}>first.</span>
            </h1>
          </div>

          <div className={`${s.wrap} ${s.heroBottom}`}>
            <div>
              <p className={s.tagline}>Shipped first, paid after.</p>
              <div className={s.ctas}>
                <ButtonLink href="/mandate" variant="primary" arrow>
                  Start as a buyer
                </ButtonLink>
                <ButtonLink href="/dashboard" variant="secondary">
                  I&apos;m a merchant
                </ButtonLink>
              </div>
            </div>
            <div className={s.stat}>
              <span className={s.statNum}>9/9</span>
              <span>attack scenarios rejected on testnet</span>
            </div>
          </div>
        </section>

        {/* ===== Maskot (setelah hero) ===== */}
        <section id="agent" className={s.section} aria-labelledby="agent-title">
          <div className={s.wrap}>
            <p className={s.eyebrow}>The agent</p>
            <div className={s.mascotGrid}>
              <MascotViewer />
              <div>
                <h2 id="agent-title" className={s.h2}>Meet the agent</h2>
                <p className={s.lede}>
                  It shops for you. <span className={s.mascotAccent}>It never decides who gets paid.</span>
                </p>
                <ul className={s.mascotList}>
                  <li>Cannot pick the payee.</li>
                  <li>Spends only inside your signed mandate.</li>
                  <li>The contract decides disputes.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ===== Cara kerja ===== */}
        <section id="how" className={s.section} aria-labelledby="how-title">
          <div className={s.wrap}>
            <p className={s.eyebrow}>01 — How it works</p>
            <h2 id="how-title" className={s.h2}>Three signatures. One escrow vault.</h2>
            <p className={s.accent}>Zero blind trust.</p>
            <div className={s.floatChips}>
              <Chip tone="dark">Signed spending cap</Chip>
              <Chip tone="neutral">Single-use nonce</Chip>
              <Chip tone="neutral">Settled by contract</Chip>
            </div>

            <div className={s.cards}>
              <article className={s.card}>
                <p className={s.cardStep}>01</p>
                <h3 className={s.cardTitle}>Buyer sets the mandate</h3>
                <p className={s.cardBody}>
                  Spending cap, allowed merchants, size and color, and deadline. Signed with ML-DSA-87 in the browser.
                </p>
              </article>
              <article className={`${s.card} ${s.cardGreen}`}>
                <p className={s.cardStep}>02</p>
                <h3 className={s.cardTitle}>Merchant signs the cart</h3>
                <p className={s.cardBody}>
                  Price and attributes are bound to the mandate. Forged or stale carts are rejected on the spot.
                </p>
              </article>
              <article className={`${s.card} ${s.cardLime}`}>
                <p className={s.cardStep}>03</p>
                <h3 className={s.cardTitle}>Escrow holds the funds</h3>
                <p className={s.cardBody}>
                  Funds are released to the merchant once shipping is recorded. Not shipped by the deadline? The funds
                  return to the buyer.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ===== Uji ===== */}
        <section id="security" className={s.section} aria-labelledby="tested-title">
          <div className={s.wrap}>
            <p className={s.eyebrow}>02 — Tested on testnet</p>
            <h2 id="tested-title" className={s.h2}>The agent can be fooled.</h2>
            <p className={s.accent}>The money stays put.</p>
            <p className={s.lede}>
              Nine attack scenarios, each with the layer that stops it. Transaction proofs are in the repository.
            </p>

            <div className={s.stats}>
              <div>
                <p className={s.statBig}>9</p>
                <p className={s.statLabel}>attack scenarios tested</p>
              </div>
              <div>
                <p className={s.statBig}>6</p>
                <p className={s.statLabel}>rejected by the escrow&apos;s openOrder</p>
              </div>
              <div>
                <p className={s.statBig}>0</p>
                <p className={s.statLabel}>AI calls in the dispute verdict</p>
              </div>
            </div>

            <div className={s.atkGrid}>
              {ATTACKS.map((a) => (
                <article key={a.id} className={`${s.atk} ${TONE_CLASS[a.tone]}`}>
                  <p className={s.atkId}>{a.id}</p>
                  <h3 className={s.atkTitle}>{a.title}</h3>
                  <Chip tone={a.tone === "green" ? "dark" : a.tone === "lime" ? "ok" : "neutral"}>{a.layer}</Chip>
                  {a.note && <p className={s.atkNote}>{a.note}</p>}
                </article>
              ))}
            </div>
            <p className={s.notice}>
              Nine of nine scenarios were rejected on testnet. Testnet fUSD has zero value.
            </p>
          </div>
        </section>

        {/* ===== Penutup ===== */}
        <section className={s.closing} aria-labelledby="closing-title">
          <div className={s.wrap}>
            <div className={s.closingBox}>
              <h2 id="closing-title" className={s.closingTitle}>Signatures that stay safe</h2>
              <p className={s.closingAccent}>after Q-Day.</p>
              <p className={s.closingBody}>
                Mandates and carts are signed with ML-DSA-87. Cart signatures are checked on-chain by the escrow contract.
                Keys never leave the browser.
              </p>
              <ButtonLink href="/mandate" variant="primary" arrow>
                Try it on testnet
              </ButtonLink>
            </div>
            <div className={s.footer}>
              <span>Nirvia · QoreChain Developer Fest 2026</span>
              <span>QoreChain testnet · fUSD has zero value</span>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
