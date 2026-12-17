import { SupportLinks } from "./SupportLinks";
import { Audience } from "./Audience";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { basePath, labels, type Locale } from "@/lib/i18n";

export function About({ locale }: { locale: Locale }) {
  const t = labels(locale);
  const root = basePath(locale);
  const team = [
    { name: t.zhouName, role: t.principal, position: t.zhouPosition, education: t.zhouEducation,
      research: t.zhouResearch, profile: "https://fic.um.edu.mo/people/waynexzhou/" },
    { name: t.wangName, role: t.coPrincipal, position: t.wangPosition, education: t.wangEducation,
      research: t.wangResearch, profile: "https://fic.um.edu.mo/people/wangye/" },
  ];
  const regions = [[t.macau, t.macauText], [t.hengqin, t.hengqinText], [t.bayArea, t.bayAreaText]];
  return (
    <main id="main" className="company">
      <header className="wrap company-intro">
        <div>
          <p className="eyebrow">{t.ourMission}</p>
          <h1>{t.about}</h1>
          <p className="mission-lead">{t.missionLead}</p>
          <p>{t.missionProblem}</p>
        </div>
        <div className="hero-visual">
          <Image unoptimized src="/images/facade.webp" alt={t.facade} width="1120" height="790" fetchPriority="high" />
        </div>
      </header>
      <section className="fact-band" id="approach">
        <div className="wrap split-section section">
          <h2>{t.approach}</h2>
          <div><p className="approach-copy">{t.missionApproach}</p>
            <Link className="text-link" href={root + "#quality"}>{t.quality}<ArrowUpRight size={16}/></Link>
          </div>
        </div>
      </section>
      <section className="wrap editorial-section" id="team">
        <h2>{t.team}</h2>
        <div className="investigators">
          {team.map((person) => (
            <article key={person.profile}>
              <p className="eyebrow">{person.role}</p>
              <h3>{person.name}</h3>
              <p className="appointment">{person.position}</p>
              <p>{person.education}</p>
              <p>{person.research}</p>
              <a className="text-link" href={person.profile} aria-label={person.name + " · " + t.facultyLink}>
                {t.facultyLink}<ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </article>
          ))}
        </div>
      </section>
      <Audience locale={locale} full />
      <section className="wrap editorial-section" id="regions">
        <h2>{t.regional}</h2>
        <div className="editorial-columns">
          {regions.map(([title, text]) => (
            <div key={title}><h3>{title}</h3><p>{text}</p></div>
          ))}
        </div>
      </section>
      <section className="wrap section split-section institutional-access" id="access">
        <div><p className="eyebrow">{t.institutional}</p><h2>{t.accessTitle}</h2></div>
        <div>
          <p>{t.institutionText}</p><p>{t.scopeTerms}</p>
          <Link href={root + "guide/#browser"} className="text-link">{t.guidePaid}<ArrowUpRight size={16}/></Link>
          <SupportLinks t={t}/>
        </div>
      </section>
      <section className="developer-band" id="scope">
        <div className="wrap developer-in">
          <div><h2>{t.scopeTitle}</h2><p>{t.scopeBody}</p></div>
          <Link className="button on-dark" href={root + "data/"}>{t.browse}</Link>
        </div>
      </section>
    </main>
  );
}
