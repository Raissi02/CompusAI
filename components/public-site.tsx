"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ChevronDown,
  Globe2,
  Menu,
  Moon,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { FormEvent, useEffect, useState } from "react";
import { Button, Dialog, Text, TextField } from "@radix-ui/themes";
import {
  PublicNewsItem,
  PublicPartner,
  PublicProgram,
  api,
  jsonBody,
} from "@/lib/api";
import {
  newsletterSchema,
  publicAdmissionSchema,
  publicContactSchema,
} from "@/lib/public-forms";
import { institutionImages, siteImages } from "@/lib/images";
import { SiteLanguage, useSitePreferences } from "@/lib/site-preferences";

const copy = {
  fr: {
    skip: "Aller au contenu",
    navLabel: "Navigation principale",
    discover: "Découvrir",
    iit: "IIT",
    isb: "ISB",
    group: "Groupe NAU",
    contact: "Contact",
    admissions: "Pré-inscription",
    themeLight: "Activer le thème sombre",
    themeDark: "Activer le thème clair",
    openMenu: "Ouvrir le menu",
    closeMenu: "Fermer le menu",
    heroEyebrow: "North American Private University · Sfax",
    heroTitle: "Une université. Des chemins pour demain.",
    heroDescription:
      "Explorez des formations en technologie, business et architecture au sein du groupe NAU.",
    explorePrograms: "Explorer les formations",
    discoverGroup: "Découvrir le groupe",
    scroll: "Défiler pour découvrir",
    programEyebrow: "Trouver sa voie",
    programTitle: "Des formations pour construire la suite.",
    programIntro:
      "Parcourez une sélection des filières de l’IIT et de l’ISB. Les équipes pédagogiques restent votre référence pour les conditions d’admission et les programmes à jour.",
    viewAll: "Voir les formations",
    groupEyebrow: "Un groupe, plusieurs expertises",
    groupTitle: "Choisissez votre environnement.",
    groupIntro:
      "Découvrez les institutions et les expertises réunies au sein du groupe NAU.",
    learnMore: "En savoir plus",
    globalEyebrow: "À Sfax, ouverts sur le monde",
    globalTitle: "Des idées qui voyagent.",
    globalDescription:
      "Des parcours ancrés à Sfax, avec des possibilités de collaboration et d’ouverture internationale.",
    statInstitutions: "institutions mises en avant",
    statPrograms: "filières présentées",
    statAddresses: "adresses à Sfax",
    aiEyebrow: "SmartCampus AI",
    aiTitle: "Un premier échange pour clarifier vos options.",
    aiDescription:
      "Posez vos questions sur les parcours et préparez une discussion avec un conseiller. Les réponses s’appuient sur les sources disponibles; les décisions d’admission restent humaines.",
    aiCta: "Découvrir l’assistant",
    aiModalTitle: "Votre espace d’orientation",
    aiModalDescription:
      "L’assistant SmartCampus AI aide à explorer les formations publiées et à préparer un échange avec l’équipe pédagogique.",
    aiModalAction: "Ouvrir SmartCampus AI",
    newsEyebrow: "La vie du groupe",
    newsTitle: "Apprendre, créer, rencontrer.",
    newsIntro:
      "Découvrez les campus, les projets et les actualités directement auprès des institutions.",
    newsIit: "Découvrir l’IIT",
    newsIsb: "Découvrir l’ISB",
    newsEmpty: "Aucune actualité n’est publiée ici pour le moment.",
    loading: "Chargement…",
    retry: "Réessayer",
    partnersEyebrow: "Ouverture internationale",
    partnersTitle: "Des échanges au-delà des frontières.",
    partnersIntro:
      "Les partenariats et leurs modalités évoluent. Contactez l’institution pour connaître les opportunités en cours.",
    newsletterTitle: "Recevoir les nouvelles du groupe NAU",
    newsletterDescription:
      "Laissez votre adresse e-mail pour recevoir les informations du groupe.",
    emailPlaceholder: "Votre adresse e-mail",
    subscribe: "S’inscrire",
    subscribing: "Envoi…",
    subscribed: "Merci, votre inscription est prise en compte.",
    contactEyebrow: "Parlons de votre projet",
    contactTitle: "Les équipes sont à votre écoute.",
    contactDescription:
      "Pour toute question sur les formations, l’admission ou les campus, contactez-nous.",
    addressIit: "Route de Tunis km 10, Technopole El Ons, Sfax",
    addressIsb: "Route Mharza km 1,5, Sfax",
    phoneIit: "(+216) 74 46 50 20",
    phoneIsb: "(+216) 70 28 26 00",
    footerText: "North American Private University · Sfax, Tunisie",
    footerWorkspace: "Espace d’orientation",
    footerPrivacy: "Les informations de programme doivent être confirmées auprès de l’institution.",
    formName: "Nom complet",
    formPhone: "Téléphone",
    formProgram: "Formation souhaitée",
    formInstitution: "Institution",
    formConsent:
      "J’accepte que l’équipe concernée me contacte au sujet de ma demande.",
    newsletterConsent: "J’accepte de recevoir les actualités. Pour me désinscrire, je peux écrire à info@nau.tn.",
    sendMessage: "Écrire à l’équipe",
    formMessage: "Votre message",
    formSubmit: "Envoyer ma demande",
    formSending: "Envoi en cours…",
    formSuccess: "Votre demande a bien été transmise.",
    formError: "La demande n’a pas pu être envoyée. Réessayez ou contactez l’institution.",
    formValidation: "Vérifiez les champs et votre consentement avant l’envoi.",
    close: "Fermer",
    institutionIit: "Institut International de Technologie",
    institutionIsb: "International School of Business",
    institutionIsa: "IIT Section of Architecture",
    institutionHealth: "Institut International des Sciences de la Santé",
    institutionExecutive: "NAU Executive",
    institutionGroup: "North American Private University",
    sloganIit: "We inspire minds!",
    sloganIsb: "Learners today... Leaders tomorrow",
  },
  en: {
    skip: "Skip to content",
    navLabel: "Main navigation",
    discover: "Discover",
    iit: "IIT",
    isb: "ISB",
    group: "NAU Group",
    contact: "Contact",
    admissions: "Pre-register",
    themeLight: "Switch to dark theme",
    themeDark: "Switch to light theme",
    openMenu: "Open menu",
    closeMenu: "Close menu",
    heroEyebrow: "North American Private University · Sfax",
    heroTitle: "One university. Many paths to what’s next.",
    heroDescription:
      "Explore programmes in technology, business and architecture within the NAU group.",
    explorePrograms: "Explore programmes",
    discoverGroup: "Discover the group",
    scroll: "Scroll to discover",
    programEyebrow: "Find your direction",
    programTitle: "Programmes to help shape what comes next.",
    programIntro:
      "Explore selected IIT and ISB study paths. Academic teams remain your source for current programme and admission information.",
    viewAll: "Explore all programmes",
    groupEyebrow: "One group, many areas of expertise",
    groupTitle: "Find your community.",
    groupIntro: "Discover the institutions and expertise brought together by the NAU group.",
    learnMore: "Learn more",
    globalEyebrow: "Based in Sfax, connected to the world",
    globalTitle: "Ideas that travel.",
    globalDescription:
      "Study paths rooted in Sfax, with opportunities for collaboration and international exchange.",
    statInstitutions: "featured institutions",
    statPrograms: "study paths featured",
    statAddresses: "Sfax locations",
    aiEyebrow: "SmartCampus AI",
    aiTitle: "A first conversation to explore your options.",
    aiDescription:
      "Ask about published study paths and prepare to speak with an adviser. Responses use available sources; admission decisions remain with people.",
    aiCta: "Explore the assistant",
    aiModalTitle: "Your orientation workspace",
    aiModalDescription:
      "SmartCampus AI helps you explore published programmes and prepare for a conversation with an academic adviser.",
    aiModalAction: "Open SmartCampus AI",
    newsEyebrow: "Life across the group",
    newsTitle: "Learn, create, connect.",
    newsIntro:
      "Explore campus life, projects and updates directly from the institutions.",
    newsIit: "Discover IIT",
    newsIsb: "Discover ISB",
    newsEmpty: "There are no updates published here yet.",
    loading: "Loading…",
    retry: "Retry",
    partnersEyebrow: "International outlook",
    partnersTitle: "Learning beyond borders.",
    partnersIntro:
      "Partnerships and opportunities change over time. Contact the institution for current details.",
    newsletterTitle: "Get updates from the NAU group",
    newsletterDescription: "Subscribe with your email address to receive group updates.",
    emailPlaceholder: "Your email address",
    subscribe: "Subscribe",
    subscribing: "Sending…",
    subscribed: "Thanks, your subscription has been received.",
    contactEyebrow: "Let’s talk about your plans",
    contactTitle: "Our teams are here to help.",
    contactDescription:
      "For questions about programmes, admissions or campuses, get in touch.",
    addressIit: "Route de Tunis km 10, Technopole El Ons, Sfax",
    addressIsb: "Route Mharza km 1.5, Sfax",
    phoneIit: "(+216) 74 46 50 20",
    phoneIsb: "(+216) 70 28 26 00",
    footerText: "North American Private University · Sfax, Tunisia",
    footerWorkspace: "Orientation workspace",
    footerPrivacy: "Programme information should be confirmed with the institution.",
    formName: "Full name",
    formPhone: "Phone",
    formProgram: "Programme of interest",
    formInstitution: "Institution",
    formConsent: "I agree to be contacted about this request.",
    newsletterConsent: "I agree to receive updates. To unsubscribe, I can email info@nau.tn.",
    sendMessage: "Send a message",
    formMessage: "Your message",
    formSubmit: "Send my request",
    formSending: "Sending…",
    formSuccess: "Your request has been sent.",
    formError: "We could not send your request. Try again or contact the institution.",
    formValidation: "Check the form fields and consent before submitting.",
    close: "Close",
    institutionIit: "International Institute of Technology",
    institutionIsb: "International School of Business",
    institutionIsa: "IIT Section of Architecture",
    institutionHealth: "International Institute of Health Sciences",
    institutionExecutive: "NAU Executive",
    institutionGroup: "North American Private University",
    sloganIit: "We inspire minds!",
    sloganIsb: "Learners today... Leaders tomorrow",
  },
} as const;

const programs = [
  { institution: "IIT", fr: "Réseaux & Cybersécurité", en: "Networks & Cybersecurity", levelFr: "Licence", levelEn: "Bachelor’s", href: "https://iit.tn" },
  { institution: "IIT", fr: "Systèmes embarqués & IoT", en: "Embedded Systems & IoT", levelFr: "Licence", levelEn: "Bachelor’s", href: "https://iit.tn" },
  { institution: "IIT", fr: "Génie logiciel", en: "Software Engineering", levelFr: "Licence", levelEn: "Bachelor’s", href: "https://iit.tn" },
  { institution: "IIT", fr: "Architecture", en: "Architecture", levelFr: "Architecture", levelEn: "Architecture", href: "https://iit.tn" },
  { institution: "ISB", fr: "Business Intelligence", en: "Business Intelligence", levelFr: "Licence", levelEn: "Bachelor’s", href: "https://isb.tn" },
  { institution: "ISB", fr: "Business Administration", en: "Business Administration", levelFr: "Licence · ENG", levelEn: "Bachelor’s · ENG", href: "https://isb.tn" },
];

const institutions = [
  { key: "iit", label: "IIT", descriptionKey: "institutionIit", href: "https://iit.tn", visual: institutionImages.iit },
  { key: "isb", label: "ISB", descriptionKey: "institutionIsb", href: "https://isb.tn", visual: institutionImages.isb },
  { key: "isa", label: "ISA", descriptionKey: "institutionIsa", href: "https://isa.tn", visual: institutionImages.isa },
  { key: "health", label: "2i2s", descriptionKey: "institutionHealth", href: "https://2i2s.tn", visual: institutionImages.health },
  { key: "executive", label: "NAU Executive", descriptionKey: "institutionExecutive", href: "https://nauexecutive.com", visual: institutionImages.executive },
];

function displayNewsDate(value: string, language: SiteLanguage) {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(value));
}

function AnimatedCounter({ value, reduceMotion }: { value: number; reduceMotion: boolean | null }) {
  const count = useMotionValue(0);
  const rounded = useTransform(count, (current) => String(Math.round(current)).padStart(2, "0"));

  useEffect(() => {
    if (reduceMotion) {
      count.set(value);
      return;
    }
    const controls = animate(count, value, { duration: 0.35, ease: "easeOut" });
    return () => controls.stop();
  }, [count, reduceMotion, value]);

  return <motion.strong>{rounded}</motion.strong>;
}

function InstitutionCard({
  institution,
  description,
  language,
}: {
  institution: (typeof institutions)[number];
  description: string;
  language: SiteLanguage;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = "logo" in institution.visual ? institution.visual.logo : undefined;
  const logoAlt = "logoAlt" in institution.visual ? institution.visual.logoAlt : `${institution.label} logo`;

  return (
    <a className="site-institution-card has-image" href={institution.href} target="_blank" rel="noreferrer">
      {imageFailed ? (
        <span className="site-institution-fallback" aria-hidden="true" />
      ) : (
        <Image
          src={institution.visual.src}
          alt={institution.visual.alt[language]}
          fill
          loading="lazy"
          sizes="(max-width: 760px) 100vw, 33vw"
          onError={() => setImageFailed(true)}
        />
      )}
      {logo && !logoFailed && (
        <span className="site-institution-logo">
          <Image
            src={logo}
            alt={logoAlt}
            width={128}
            height={72}
            loading="lazy"
            onError={() => setLogoFailed(true)}
          />
        </span>
      )}
      <span className="site-institution-overlay" />
      <span className="site-institution-name">{institution.label}</span>
      <span className="site-institution-description">{description}</span>
      <span className="site-institution-link">{language === "fr" ? "En savoir plus" : "Learn more"}<ArrowRight size={15} /></span>
    </a>
  );
}

function AdmissionForm({
  language,
}: {
  language: SiteLanguage;
}) {
  const text = copy[language];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [institution, setInstitution] = useState<"IIT" | "ISB">("IIT");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const parsed = publicAdmissionSchema.safeParse({
      name: form.get("name"),
      email: form.get("email"),
      phone: form.get("phone"),
      program: form.get("program"),
      institution,
      consent: form.get("consent") === "on",
    });
    if (!parsed.success) {
      setError(text.formValidation);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/api/admissions", {
        method: "POST",
        body: jsonBody(parsed.data),
      });
      setSuccess(true);
      formElement.reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.formError);
    } finally {
      setBusy(false);
    }
  }

  if (success) {
    return <p className="site-form-success" role="status">{text.formSuccess}</p>;
  }

  return (
    <form className="site-form" onSubmit={submit} aria-busy={busy}>
      <label>{text.formName}<input name="name" autoComplete="name" minLength={2} maxLength={160} required /></label>
      <label>{language === "fr" ? "E-mail" : "Email"}<input name="email" type="email" autoComplete="email" maxLength={320} required /></label>
      <label>{text.formPhone}<input name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={32} required /></label>
      <label>{text.formInstitution}
        <select
          value={institution}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "IIT" || value === "ISB") setInstitution(value);
          }}
        >
          <option value="IIT">IIT</option>
          <option value="ISB">ISB</option>
        </select>
      </label>
      <label>{text.formProgram}<input name="program" minLength={2} maxLength={180} required /></label>
      <label className="site-consent"><input name="consent" type="checkbox" required /> <span>{text.formConsent}</span></label>
      {error && <p className="site-form-error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? text.formSending : text.formSubmit}<ArrowRight size={16} aria-hidden="true" /></Button>
    </form>
  );
}

function ContactForm({ language }: { language: SiteLanguage }) {
  const text = copy[language];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const parsed = publicContactSchema.safeParse({
      name: form.get("name"),
      email: form.get("email"),
      message: form.get("message"),
      consent: form.get("consent") === "on",
    });
    if (!parsed.success) {
      setError(text.formValidation);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/api/contact", { method: "POST", body: jsonBody(parsed.data) });
      formElement.reset();
      setSuccess(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.formError);
    } finally {
      setBusy(false);
    }
  }

  if (success) return <p className="site-form-success" role="status">{text.formSuccess}</p>;

  return (
    <form className="site-form" onSubmit={submit} aria-busy={busy}>
      <label>{text.formName}<input name="name" autoComplete="name" minLength={2} maxLength={160} required /></label>
      <label>{language === "fr" ? "E-mail" : "Email"}<input name="email" type="email" autoComplete="email" maxLength={320} required /></label>
      <label>{text.formMessage}<textarea name="message" minLength={10} maxLength={4000} rows={5} required /></label>
      <label className="site-consent"><input name="consent" type="checkbox" required /> <span>{text.formConsent}</span></label>
      {error && <p className="site-form-error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? text.formSending : text.sendMessage}<ArrowRight size={16} aria-hidden="true" /></Button>
    </form>
  );
}

export function PublicSite() {
  const { language, setLanguage, theme, toggleTheme } = useSitePreferences();
  const text = copy[language];
  const reduceMotion = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);
  const [admissionOpen, setAdmissionOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [newsletterBusy, setNewsletterBusy] = useState(false);
  const [newsletterMessage, setNewsletterMessage] = useState("");
  const [newsletterError, setNewsletterError] = useState("");
  const [publicPrograms, setPublicPrograms] = useState<PublicProgram[]>([]);
  const [programError, setProgramError] = useState("");
  const [news, setNews] = useState<PublicNewsItem[]>([]);
  const [newsState, setNewsState] = useState<"loading" | "ready" | "error">("loading");
  const [newsError, setNewsError] = useState("");
  const [partnerItems, setPartnerItems] = useState<PublicPartner[]>([]);
  const [partnersState, setPartnersState] = useState<"loading" | "ready" | "error">("loading");
  const [partnersError, setPartnersError] = useState("");

  useEffect(() => {
    let active = true;
    void api<PublicProgram[]>("/api/public/programs")
      .then((result) => { if (active) setPublicPrograms(result); })
      .catch((caught: unknown) => { if (active) setProgramError(caught instanceof Error ? caught.message : text.formError); });
    void api<PublicNewsItem[]>("/api/news")
      .then((result) => {
        if (active) {
          setNews(result);
          setNewsState("ready");
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setNewsError(caught instanceof Error ? caught.message : text.formError);
          setNewsState("error");
        }
      });
    void api<PublicPartner[]>("/api/partners")
      .then((result) => {
        if (active) {
          setPartnerItems(result);
          setPartnersState("ready");
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setPartnersError(caught instanceof Error ? caught.message : text.formError);
          setPartnersState("error");
        }
      });
    return () => { active = false; };
  }, [text.formError]);

  async function subscribe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const parsed = newsletterSchema.safeParse({
      email: form.get("email"),
      consent: form.get("consent") === "on",
    });
    if (!parsed.success) {
      setNewsletterError(text.formValidation);
      return;
    }
    setNewsletterBusy(true);
    setNewsletterMessage("");
    setNewsletterError("");
    try {
      await api("/api/newsletter", {
        method: "POST",
        body: jsonBody(parsed.data),
      });
      setNewsletterMessage(text.subscribed);
      formElement.reset();
    } catch (caught) {
      setNewsletterError(caught instanceof Error ? caught.message : text.formError);
    } finally {
      setNewsletterBusy(false);
    }
  }

  const transition = reduceMotion ? { duration: 0 } : { duration: 0.35, ease: "easeOut" as const };
  const visiblePrograms = publicPrograms.length
    ? publicPrograms.slice(0, 6).map((program) => ({
        institution: program.institution,
        fr: program.title,
        en: program.title,
        levelFr: program.level,
        levelEn: program.level,
        href: program.institution === "IIT" ? "https://iit.tn" : "https://isb.tn",
      }))
    : programs;

  return (
    <main className="nau-site" id="main-content">
      <a className="site-skip-link" href="#site-content">{text.skip}</a>
      <header className="site-header">
        <Link className="site-brand" href="/" aria-label={text.institutionGroup}>
          <span className="site-brand-logo">
            <Image src={siteImages.brandLogo} alt="" width={148} height={80} priority />
          </span>
          <span className="site-brand-text"><strong>NAU</strong><small>SFAX · TUNISIA</small></span>
        </Link>
        <button
          className="site-mobile-toggle"
          type="button"
          aria-expanded={menuOpen}
          aria-controls="site-navigation"
          aria-label={menuOpen ? text.closeMenu : text.openMenu}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav id="site-navigation" className={`site-navigation ${menuOpen ? "is-open" : ""}`} aria-label={text.navLabel}>
          <a href="#formations" onClick={() => setMenuOpen(false)}>{text.discover}</a>
          <details className="site-nav-menu">
            <summary>{text.iit}<ChevronDown size={14} /></summary>
            <div className="site-mega-menu">
              <span className="site-menu-kicker">IIT</span>
              <a href="#formations" onClick={() => setMenuOpen(false)}>{language === "fr" ? "Licences & ingénierie" : "Bachelor’s & engineering"}</a>
              <a href="https://iit.tn" target="_blank" rel="noreferrer">{language === "fr" ? "Université · Campus · R&D" : "University · Campus · Research"}</a>
              <a href="https://iit.tn" target="_blank" rel="noreferrer">{language === "fr" ? "Admission & vie estudiantine" : "Admissions & student life"}</a>
            </div>
          </details>
          <details className="site-nav-menu">
            <summary>{text.isb}<ChevronDown size={14} /></summary>
            <div className="site-mega-menu">
              <span className="site-menu-kicker">ISB</span>
              <a href="#formations" onClick={() => setMenuOpen(false)}>{language === "fr" ? "Licences & Masters" : "Bachelor’s & Master’s"}</a>
              <a href="https://isb.tn" target="_blank" rel="noreferrer">{language === "fr" ? "À propos & international" : "About & international"}</a>
              <a href="https://isb.tn" target="_blank" rel="noreferrer">{language === "fr" ? "Vie estudiantine & carrière" : "Student life & careers"}</a>
            </div>
          </details>
          <details className="site-nav-menu">
            <summary>{text.group}<ChevronDown size={14} /></summary>
            <div className="site-mega-menu">
              <span className="site-menu-kicker">NAU GROUP</span>
              {institutions.map((item) => <a href={item.href} target="_blank" rel="noreferrer" key={item.key}>{item.label}</a>)}
            </div>
          </details>
          <a href="#contact" onClick={() => setMenuOpen(false)}>{text.contact}</a>
        </nav>
        <div className="site-actions">
          <button className="site-icon-button" type="button" onClick={() => setLanguage(language === "fr" ? "en" : "fr")} aria-label={language === "fr" ? "Switch to English" : "Passer en français"}>
            <Globe2 size={17} aria-hidden="true" /><span>{language.toUpperCase()}</span>
          </button>
          <button className="site-icon-button" type="button" onClick={toggleTheme} aria-label={theme === "light" ? text.themeLight : text.themeDark}>
            {theme === "light" ? <Moon size={17} aria-hidden="true" /> : <Sun size={17} aria-hidden="true" />}
          </button>
          <Button className="site-header-cta" onClick={() => setAdmissionOpen(true)}>{text.admissions}<ArrowRight size={15} aria-hidden="true" /></Button>
        </div>
      </header>

      <div id="site-content">
        <section className="site-hero" aria-labelledby="hero-title">
          <Image
            className="site-hero-image"
            src={siteImages.hero}
            alt=""
            fill
            priority
            sizes="100vw"
          />
          {!reduceMotion && (
            <video
              className="site-hero-video"
              autoPlay
              loop
              muted
              playsInline
              preload="none"
              poster={siteImages.hero}
              aria-hidden="true"
            >
              <source src={siteImages.heroVideo} type="video/mp4" />
            </video>
          )}
          <div className="site-hero-shade" />
          <div className="site-hero-content">
            <motion.p className="site-eyebrow site-eyebrow-light" initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={transition}>
              <span />{text.heroEyebrow}
            </motion.p>
            <motion.h1 id="hero-title" initial={reduceMotion ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ ...transition, delay: reduceMotion ? 0 : 0.08 }}>
              {text.heroTitle}
            </motion.h1>
            <motion.p className="site-hero-description" initial={reduceMotion ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ ...transition, delay: reduceMotion ? 0 : 0.16 }}>
              {text.heroDescription}
            </motion.p>
            <div className="site-hero-actions">
              <button className="site-button site-button-gold" type="button" onClick={() => setAdmissionOpen(true)}>
                {language === "fr" ? "Pré-inscription" : "Pre-register"}<ArrowRight size={17} />
              </button>
              <Link className="site-button site-button-glass" href="/workspace?mode=guest">
                {language === "fr" ? "Parler à SmartCampus AI" : "Talk to SmartCampus AI"}
              </Link>
            </div>
            <div className="site-hero-slogans">
              <span>{text.sloganIit}</span><i aria-hidden="true" />
              <span>{text.sloganIsb}</span>
            </div>
          </div>
          <a className="site-scroll-cue" href="#formations"><ArrowDown size={16} />{text.scroll}</a>
          <span className="site-hero-index" aria-hidden="true">01 / NAU</span>
        </section>

        <section className="site-section site-school-choice" id="choisir" aria-labelledby="school-choice-title">
          <div className="site-section-heading">
            <div>
              <p className="site-eyebrow"><span />{language === "fr" ? "Deux écoles, plusieurs chemins" : "Two schools, many paths"}</p>
              <h2 id="school-choice-title">{language === "fr" ? "Quelle école est faite pour moi ?" : "Which school is for me?"}</h2>
            </div>
            <p>{language === "fr" ? "Comparez les domaines et les parcours, puis échangez avec SmartCampus AI pour préciser vos questions." : "Compare areas and study paths, then talk with SmartCampus AI to clarify your questions."}</p>
          </div>
          <div className="site-school-grid">
            {([
              {
                code: "IIT",
                title: language === "fr" ? "Technologie, ingénierie & architecture" : "Technology, engineering & architecture",
                areas: language === "fr" ? "Ingénierie · architecture · informatique" : "Engineering · architecture · computer science",
                programs: language === "fr"
                  ? ["Génie logiciel", "Réseaux & cybersécurité", "Architecture"]
                  : ["Software engineering", "Networks & cybersecurity", "Architecture"],
                languages: language === "fr" ? "Français · anglais" : "French · English",
                levels: language === "fr" ? "Licences · mastères" : "Bachelor’s · master’s",
                best: language === "fr" ? "vous aimez résoudre des problèmes et concevoir des choses." : "you like solving problems and designing things.",
                link: "https://iit.tn",
              },
              {
                code: "ISB",
                title: language === "fr" ? "Business, finance & droit" : "Business, finance & law",
                areas: language === "fr" ? "Business · finance · marketing · droit · MBA" : "Business · finance · marketing · law · MBA",
                programs: language === "fr"
                  ? ["Licence en Business Administration (LBA)", "Licence en Business Intelligence", "Master in Business Administration (MBA)"]
                  : ["Licence in Business Administration (LBA)", "Business Intelligence", "Master of Business Administration (MBA)"],
                languages: language === "fr" ? "Français · anglais" : "French · English",
                levels: language === "fr" ? "Licences · mastères · MBA" : "Bachelor’s · master’s · MBA",
                best: language === "fr" ? "vous aimez comprendre les organisations et prendre des décisions." : "you like understanding organisations and making decisions.",
                link: "https://isb.tn",
              },
            ]).map((school, index) => (
              <motion.article
                className={`site-school-card site-school-card-${school.code.toLowerCase()}`}
                key={school.code}
                initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ ...transition, delay: reduceMotion ? 0 : index * 0.08 }}
              >
                <div className="site-school-card-heading"><span>{school.code}</span><h3>{school.title}</h3></div>
                <p className="site-school-areas">{school.areas}</p>
                <strong>{language === "fr" ? "Parcours à explorer" : "Programmes to explore"}</strong>
                <ul>{school.programs.map((program) => <li key={program}>{program}</li>)}</ul>
                <dl>
                  <div><dt>{language === "fr" ? "Langues" : "Languages"}</dt><dd>{school.languages}</dd></div>
                  <div><dt>{language === "fr" ? "Diplômes" : "Degree levels"}</dt><dd>{school.levels}</dd></div>
                </dl>
                <p className="site-school-best"><b>{language === "fr" ? "Idéal si vous aimez" : "Best if you like"}:</b> {school.best}</p>
                <div className="site-school-actions">
                  <a className="site-button site-button-blue" href={school.link} target="_blank" rel="noreferrer">{language === "fr" ? "Voir les formations" : "See programmes"}<ArrowRight size={16} /></a>
                  <Link className="site-button site-button-outline" href="/workspace?mode=guest">{language === "fr" ? "Demander à l’IA" : "Ask the AI"}</Link>
                </div>
              </motion.article>
            ))}
          </div>
        </section>

        <section className="site-section site-comparison" aria-labelledby="comparison-title">
          <div className="site-section-heading">
            <div>
              <p className="site-eyebrow"><span />{language === "fr" ? "Comparer en un coup d’œil" : "At a glance"}</p>
              <h2 id="comparison-title">{language === "fr" ? "IIT ou ISB ?" : "IIT or ISB?"}</h2>
            </div>
          </div>
          <div className="site-comparison-scroll" role="region" aria-label={language === "fr" ? "Comparaison IIT et ISB" : "IIT and ISB comparison"} tabIndex={0}>
            <table className="site-comparison-table">
              <thead><tr><th scope="col">{language === "fr" ? "Votre intérêt" : "Your interest"}</th><th scope="col">IIT</th><th scope="col">ISB</th></tr></thead>
              <tbody>
                <tr><th scope="row">{language === "fr" ? "Domaines" : "Study areas"}</th><td>{language === "fr" ? "Ingénierie, architecture, informatique" : "Engineering, architecture, computer science"}</td><td>{language === "fr" ? "Business, finance, marketing, droit" : "Business, finance, marketing, law"}</td></tr>
                <tr><th scope="row">{language === "fr" ? "Parcours" : "Degree paths"}</th><td>{language === "fr" ? "Licences et mastères" : "Bachelor’s and master’s"}</td><td>{language === "fr" ? "Licences, mastères et MBA" : "Bachelor’s, master’s and MBA"}</td></tr>
                <tr><th scope="row">{language === "fr" ? "À explorer" : "Explore"}</th><td>{language === "fr" ? "Génie logiciel, réseaux, architecture" : "Software engineering, networks, architecture"}</td><td>{language === "fr" ? "Business Intelligence, administration, finance" : "Business Intelligence, administration, finance"}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="site-section site-programs" id="formations" aria-labelledby="program-title">
          <div className="site-section-heading">
            <div>
              <p className="site-eyebrow"><span />{text.programEyebrow}</p>
              <h2 id="program-title">{text.programTitle}</h2>
            </div>
            <p>{text.programIntro}</p>
          </div>
          <div className="site-program-grid">
            {visiblePrograms.map((program, index) => (
              <motion.a
                className={`site-program-card site-program-${program.institution.toLowerCase()}`}
                href={program.href}
                target="_blank"
                rel="noreferrer"
                key={`${program.institution}-${program.fr}`}
                initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ ...transition, delay: reduceMotion ? 0 : index * 0.045 }}
              >
                <span className="site-program-top"><span>{program.institution}</span><ArrowRight size={16} /></span>
                <span className="site-program-title">{language === "fr" ? program.fr : program.en}</span>
                <span className="site-program-level">{language === "fr" ? program.levelFr : program.levelEn}</span>
              </motion.a>
            ))}
          </div>
          {programError && <p className="site-inline-error" role="alert">{programError}</p>}
          <a className="site-text-link" href="https://iit.tn" target="_blank" rel="noreferrer">{text.viewAll}<ArrowRight size={16} /></a>
        </section>

        <section className="site-world-section" aria-labelledby="world-title">
          <div className="site-world-image">
            <Image src={siteImages.groupFeature} alt={language === "fr" ? "Étudiants de l’ISB réunis sur scène" : "ISB students gathered on stage"} fill sizes="(max-width: 760px) 100vw, 48vw" />
          </div>
          <div className="site-world-copy">
            <p className="site-eyebrow site-eyebrow-light"><span />{text.globalEyebrow}</p>
            <h2 id="world-title">{text.globalTitle}</h2>
            <p>{text.globalDescription}</p>
            <div className="site-stats">
              <div><AnimatedCounter value={2} reduceMotion={reduceMotion} /><span>{text.statInstitutions}</span></div>
              <div><AnimatedCounter value={18} reduceMotion={reduceMotion} /><span>{text.statPrograms}</span></div>
              <div><AnimatedCounter value={2} reduceMotion={reduceMotion} /><span>{text.statAddresses}</span></div>
            </div>
          </div>
        </section>

        <section className="site-section site-group" id="groupe" aria-labelledby="group-title">
          <div className="site-section-heading">
            <div>
              <p className="site-eyebrow"><span />{text.groupEyebrow}</p>
              <h2 id="group-title">{text.groupTitle}</h2>
            </div>
            <p>{text.groupIntro}</p>
          </div>
          <div className="site-institution-grid">
            {institutions.map((institution) => (
              <InstitutionCard
                key={institution.key}
                institution={institution}
                description={text[institution.descriptionKey as keyof typeof text]}
                language={language}
              />
            ))}
          </div>
        </section>

        <section className="site-section site-admission-steps" aria-labelledby="admission-steps-title">
          <div className="site-section-heading">
            <div><p className="site-eyebrow"><span />{language === "fr" ? "Votre parcours" : "Your next steps"}</p><h2 id="admission-steps-title">{language === "fr" ? "L’admission en quatre étapes." : "Admission in four steps."}</h2></div>
            <p>{language === "fr" ? "Les équipes des écoles confirment les conditions et les décisions officielles." : "School teams confirm official requirements and decisions."}</p>
          </div>
          <div className="site-admission-grid">
            {([
              [language === "fr" ? "Choisir" : "Explore", language === "fr" ? "Identifiez les domaines qui vous intéressent." : "Find the subjects and fields that interest you."],
              [language === "fr" ? "Échanger" : "Talk", language === "fr" ? "Posez vos premières questions à SmartCampus AI." : "Ask SmartCampus AI your first questions."],
              [language === "fr" ? "Candidater" : "Apply", language === "fr" ? "Pré-inscrivez-vous auprès de l’école concernée." : "Pre-register with the school you have chosen."],
              [language === "fr" ? "Confirmer" : "Confirm", language === "fr" ? "Validez votre dossier avec l’équipe des admissions." : "Confirm your application with the admissions team."],
            ] as const).map(([title, detail], index) => (
              <motion.article key={title} initial={reduceMotion ? false : { opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: reduceMotion ? 0 : 0.24, ease: "easeOut", delay: reduceMotion ? 0 : index * 0.05 }}>
                <span>0{index + 1}</span><h3>{title}</h3><p>{detail}</p>
              </motion.article>
            ))}
          </div>
        </section>

        <section className="site-section site-life" aria-labelledby="student-life-title">
          <div className="site-section-heading">
            <div><p className="site-eyebrow"><span />{language === "fr" ? "Au-delà des cours" : "Beyond the classroom"}</p><h2 id="student-life-title">{language === "fr" ? "La vie étudiante, en images." : "Student life, in focus."}</h2></div>
            <p>{language === "fr" ? "Découvrez les espaces et les moments partagés au sein des campus du groupe." : "Discover the spaces and shared moments across the group’s campuses."}</p>
          </div>
          <div className="site-life-gallery">
            <figure><Image src={siteImages.studentLife.engineering} alt={language === "fr" ? "Étudiants en ingénierie à l’IIT" : "IIT engineering students"} width={720} height={450} loading="lazy" /><figcaption>IIT · {language === "fr" ? "Ingénierie" : "Engineering"}</figcaption></figure>
            <figure><Image src={siteImages.studentLife.campus} alt={language === "fr" ? "Événement étudiant de l’ISB" : "ISB student event"} width={720} height={450} loading="lazy" /><figcaption>ISB · {language === "fr" ? "Vie de campus" : "Campus life"}</figcaption></figure>
            <figure><Image src={siteImages.studentLife.architecture} alt={language === "fr" ? "Projet d’architecture étudiant" : "Student architecture project"} width={720} height={450} loading="lazy" /><figcaption>IIT · {language === "fr" ? "Architecture" : "Architecture"}</figcaption></figure>
          </div>
        </section>

        <section className="site-ai-section" aria-labelledby="ai-title">
          <div className="site-ai-orbit" aria-hidden="true"><span /><span /><span /></div>
          <div className="site-ai-copy">
            <p className="site-eyebrow site-eyebrow-light"><span /><Sparkles size={14} />{text.aiEyebrow}</p>
            <h2 id="ai-title">{text.aiTitle}</h2>
            <p>{text.aiDescription}</p>
            <button className="site-button site-button-gold" type="button" onClick={() => setAiOpen(true)}>{text.aiCta}<ArrowRight size={17} /></button>
          </div>
          <div className="site-ai-mark" aria-hidden="true">AI</div>
        </section>

        <section className="site-section site-news" aria-labelledby="news-title">
          <div className="site-section-heading">
            <div>
              <p className="site-eyebrow"><span />{text.newsEyebrow}</p>
              <h2 id="news-title">{text.newsTitle}</h2>
            </div>
            <p>{text.newsIntro}</p>
          </div>
          {newsState === "loading" && <p className="site-content-state" role="status">{text.loading}</p>}
          {newsState === "error" && <p className="site-inline-error" role="alert">{newsError}</p>}
          {newsState === "ready" && news.length > 0 && (
            <div className="site-news-grid">
              {news.map((item) => (
                <a className="site-news-card site-news-item" href={item.url} target="_blank" rel="noreferrer" key={item.id}>
                  <span className="site-news-label">{item.institution} · {displayNewsDate(item.published_at, language)}</span>
                  <strong>{item.title}</strong><p>{item.summary}</p><ArrowRight size={17} />
                </a>
              ))}
            </div>
          )}
          {newsState === "ready" && news.length === 0 && (
            <div className="site-news-empty">
              <Text size="2" color="gray">{text.newsEmpty}</Text>
              <div><a href="https://iit.tn" target="_blank" rel="noreferrer">{text.newsIit}<ArrowRight size={15} /></a><a href="https://isb.tn" target="_blank" rel="noreferrer">{text.newsIsb}<ArrowRight size={15} /></a></div>
            </div>
          )}
        </section>

        <section className="site-partners" aria-labelledby="partners-title">
          <div className="site-partners-copy">
            <p className="site-eyebrow"><span />{text.partnersEyebrow}</p>
            <h2 id="partners-title">{text.partnersTitle}</h2>
            <p>{text.partnersIntro}</p>
          </div>
          {partnersState === "loading" && <p className="site-content-state" role="status">{text.loading}</p>}
          {partnersState === "error" && (
            <>
              <p className="site-inline-error" role="alert">{partnersError}</p>
              <div className="site-partner-list" role="list" aria-label={text.partnersEyebrow}>
                {["Westcliff University", "Université Laval", "Universidade do Minho", "Rennes School of Business", "MBS", "ESC", "EUM"].map((partner, index) => (
                  <motion.span className="site-partner-card" role="listitem" initial={reduceMotion ? false : { opacity: 0, x: 10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut", delay: reduceMotion ? 0 : Math.min(index * 0.04, 0.16) }} key={partner}>{partner}</motion.span>
                ))}
              </div>
            </>
          )}
          {partnersState === "ready" && partnerItems.length === 0 && <p className="site-content-state">{text.newsEmpty}</p>}
          {partnersState === "ready" && partnerItems.length > 0 && (
            <div className="site-partner-list" role="list" aria-label={text.partnersEyebrow}>
              {partnerItems.map((partner, index) => partner.url
                ? <motion.a className="site-partner-card" role="listitem" initial={reduceMotion ? false : { opacity: 0, x: 10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut", delay: reduceMotion ? 0 : Math.min(index * 0.04, 0.16) }} href={partner.url} target="_blank" rel="noreferrer" key={partner.name}>{partner.name}</motion.a>
                : <motion.span className="site-partner-card" role="listitem" initial={reduceMotion ? false : { opacity: 0, x: 10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut", delay: reduceMotion ? 0 : Math.min(index * 0.04, 0.16) }} key={partner.name}>{partner.name}</motion.span>)}
            </div>
          )}
        </section>

        <section className="site-section site-faq" aria-labelledby="faq-title">
          <div className="site-section-heading">
            <div><p className="site-eyebrow"><span />FAQ</p><h2 id="faq-title">{language === "fr" ? "Vos questions, nos réponses." : "Your questions, answered."}</h2></div>
            <p>{language === "fr" ? "Pour toute information officielle ou à jour, contactez directement l’école concernée." : "For official or current information, contact the relevant school directly."}</p>
          </div>
          <div className="site-faq-list">
            {([
              [language === "fr" ? "Comment choisir entre IIT et ISB ?" : "How do I choose between IIT and ISB?", language === "fr" ? "L’IIT rassemble des parcours en ingénierie, informatique et architecture. L’ISB se concentre sur le business, la finance, le marketing et le droit. Comparez les matières qui vous intéressent et demandez conseil." : "IIT focuses on engineering, computer science and architecture. ISB focuses on business, finance, marketing and law. Compare subjects that interest you and ask an adviser."],
              [language === "fr" ? "Puis-je poser une question sans créer de compte ?" : "Can I ask a question without an account?", language === "fr" ? "Oui. Ouvrez SmartCampus AI en mode invité pour explorer les parcours sans créer de compte." : "Yes. Open SmartCampus AI as a guest to explore study paths without creating an account."],
              [language === "fr" ? "Où confirmer les conditions d’admission ?" : "Where can I confirm admission requirements?", language === "fr" ? "Les équipes des admissions de l’IIT et de l’ISB confirment les exigences et les décisions officielles." : "The IIT and ISB admissions teams confirm current requirements and official decisions."],
            ] as const).map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p></details>)}
          </div>
        </section>

        <section className="site-final-cta" aria-labelledby="final-cta-title">
          <p className="site-eyebrow site-eyebrow-light"><span />SmartCampus AI</p>
          <h2 id="final-cta-title">{language === "fr" ? "Prêt à trouver votre prochaine étape ?" : "Ready to find your next step?"}</h2>
          <p>{language === "fr" ? "Commencez par une question ou envoyez une demande de pré-inscription." : "Start with a question or send a pre-registration request."}</p>
          <div className="site-hero-actions">
            <button className="site-button site-button-gold" type="button" onClick={() => setAdmissionOpen(true)}>{language === "fr" ? "Pré-inscription" : "Pre-register"}<ArrowRight size={17} /></button>
            <Link className="site-button site-button-glass" href="/workspace?mode=guest">{language === "fr" ? "Parler à SmartCampus AI" : "Talk to SmartCampus AI"}</Link>
          </div>
        </section>

        <section className="site-newsletter">
          <div>
            <p className="site-eyebrow site-eyebrow-light"><span />NAU · NEWS</p>
            <h2>{text.newsletterTitle}</h2>
            <p>{text.newsletterDescription}</p>
          </div>
          <form className="site-newsletter-form" onSubmit={subscribe} aria-busy={newsletterBusy}>
            <div className="site-newsletter-input">
              <TextField.Root name="email" type="email" autoComplete="email" placeholder={text.emailPlaceholder} aria-label={text.emailPlaceholder} maxLength={320} required />
              <Button type="submit" disabled={newsletterBusy}>{newsletterBusy ? text.subscribing : text.subscribe}<ArrowRight size={15} /></Button>
            </div>
            <label className="site-consent site-newsletter-consent">
              <input name="consent" type="checkbox" required />
              <span>{text.newsletterConsent}</span>
            </label>
            {newsletterMessage && <p className="site-form-success" role="status">{newsletterMessage}</p>}
            {newsletterError && <p className="site-form-error" role="alert">{newsletterError}</p>}
          </form>
        </section>

        <section className="site-contact site-section" id="contact" aria-labelledby="contact-title">
          <div>
            <p className="site-eyebrow"><span />{text.contactEyebrow}</p>
            <h2 id="contact-title">{text.contactTitle}</h2>
            <p className="site-contact-intro">{text.contactDescription}</p>
            <Button className="site-contact-button" onClick={() => setContactOpen(true)}>{text.sendMessage}<ArrowRight size={16} /></Button>
          </div>
          <div className="site-contact-details">
            <article><span>IIT</span><p>{text.addressIit}</p><a href="tel:+21674465020">{text.phoneIit}</a><a href="mailto:info@iit.tn">info@iit.tn</a></article>
            <article><span>ISB</span><p>{text.addressIsb}</p><a href="tel:+21670282600">{text.phoneIsb}</a><a href="mailto:info@isb.ens.tn">info@isb.ens.tn</a></article>
            <article><span>NAU</span><p>{language === "fr" ? "North American Private University, Sfax" : "North American Private University, Sfax"}</p><a href="mailto:info@nau.tn">info@nau.tn</a></article>
          </div>
        </section>
      </div>

      <footer className="site-footer">
        <Link className="site-footer-brand" href="/" aria-label="NAU home">
          <Image src={siteImages.brandLogo} alt="North American Private University" width={140} height={76} />
        </Link>
        <p>{text.footerText}</p>
        <div><Link href="/workspace">{text.footerWorkspace}</Link><span>{text.footerPrivacy}</span></div>
        <span className="site-copyright">© {new Date().getFullYear()} NAU</span>
      </footer>

      <Dialog.Root open={admissionOpen} onOpenChange={setAdmissionOpen}>
        <Dialog.Content className="site-dialog-content" maxWidth="480px">
          <Dialog.Title>{text.admissions}</Dialog.Title>
          <Dialog.Description size="2" mb="4">{language === "fr" ? "Indiquez vos coordonnées et l’équipe de l’institution sélectionnée vous recontactera." : "Share your details and the selected institution’s team will contact you."}</Dialog.Description>
          <AdmissionForm language={language} />
          <Dialog.Close>
            <Button className="site-dialog-close" variant="ghost" aria-label={text.close}>{text.close}</Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Root>

      <Dialog.Root open={contactOpen} onOpenChange={setContactOpen}>
        <Dialog.Content className="site-dialog-content" maxWidth="480px">
          <Dialog.Title>{text.contact}</Dialog.Title>
          <Dialog.Description size="2" mb="4">{text.contactDescription}</Dialog.Description>
          <ContactForm language={language} />
          <Dialog.Close><Button className="site-dialog-close" variant="ghost">{text.close}</Button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Root>

      <Dialog.Root open={aiOpen} onOpenChange={setAiOpen}>
        <Dialog.Content className="site-dialog-content" maxWidth="440px">
          <Dialog.Title>{text.aiModalTitle}</Dialog.Title>
          <Dialog.Description size="2" mb="4">{text.aiModalDescription}</Dialog.Description>
          <Link className="site-button site-button-blue" href="/workspace?mode=guest">{text.aiModalAction}<ArrowRight size={16} /></Link>
          <Dialog.Close><Button className="site-dialog-close" variant="ghost">{text.close}</Button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Root>
      <AnimatePresence>
        {menuOpen && <motion.span className="site-menu-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} aria-hidden="true" onClick={() => setMenuOpen(false)} />}
      </AnimatePresence>
    </main>
  );
}
