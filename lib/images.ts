export const siteImages = {
  brandLogo: "/images/brand/naulogo.webp",
  hero: "/students-studying.jpg",
  heroVideo: "/images/brand/nau-campus.mp4",
  groupFeature: "/images/brand/isb-campus.webp",
  studentLife: {
    engineering: "/images/brand/iit-engineering.webp",
    campus: "/images/brand/isb-campus.webp",
    architecture: "/images/brand/iit-architecture.webp",
  },
} as const;

export const institutionImages = {
  iit: {
    src: "/students-studying.jpg",
    logo: "/images/brand/logo-iit-blanc.webp",
    logoAlt: "IIT logo",
    alt: {
      fr: "Étudiants de l’IIT collaborant sur un projet",
      en: "IIT students collaborating on a project",
    },
    source: "/students-studying.jpg",
  },
  isb: {
    src: "/images/brand/isb-campus.webp",
    logo: "/images/brand/logo-isb.webp",
    logoAlt: "ISB logo",
    alt: {
      fr: "Étudiants de l’ISB réunis sur le campus",
      en: "ISB students gathered on campus",
    },
    source: "/images/brand/isb-campus.webp",
  },
  isa: {
    src: "/images/institutions/isa-campus.webp",
    logo: "/images/brand/naulogo.webp",
    logoAlt: "NAU group logo",
    alt: {
      fr: "Campus et étudiants de l’Institut International de Technologie",
      en: "International Institute of Technology campus and students",
    },
    source: "https://iit.tn/wp-content/uploads/2024/04/IIT-jour-10114-1280x965.png",
  },
  health: {
    src: "/images/institutions/2i2s-health.webp",
    logo: "/images/institutions/2i2s-mark.webp",
    logoAlt: "2i2s logo",
    alt: {
      fr: "Professionnels et étudiants en sciences de la santé",
      en: "Health sciences students and professionals",
    },
    source: "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1400&q=85",
    logoSource: "https://iit.tn/wp-content/uploads/2026/12/logo.png",
  },
  executive: {
    src: "/images/institutions/nau-executive.webp",
    logo: "/images/brand/naulogo.webp",
    logoAlt: "NAU group logo",
    alt: {
      fr: "Participants à une formation professionnelle en équipe",
      en: "Professionals collaborating in an executive training session",
    },
    source: "https://images.unsplash.com/photo-1521737711867-e3b97375f902?auto=format&fit=crop&w=1400&q=85",
  },
} as const;
