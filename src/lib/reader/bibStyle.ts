/**
 * One consistent BibTeX style for camera-ready papers (ICML / NeurIPS / CoRL conventions):
 *  - venues spelled out in full ("ICML" → "International Conference on Machine Learning")
 *  - conference paper: @inproceedings with author, title, booktitle, year
 *  - journal paper: @article with author, title, journal, volume, number, pages, year
 *  - arXiv / OpenReview: @article with author, title, journal ("arXiv preprint arXiv:…" / "OpenReview"), year
 *  - no url, except for web pages and blog posts (@misc with url)
 */

export type BibKind = "conference" | "journal" | "arxiv" | "openreview" | "web";

export interface BibInput {
  kind: BibKind;
  title: string;
  authors: string[];
  year: number | string | null;
  venue?: string | null; // booktitle or journal, any spelling
  volume?: string | null;
  number?: string | null;
  pages?: string | null;
  arxivId?: string | null;
  url?: string | null;
  key?: string | null;
}

export interface ParsedBib {
  type: string;
  key: string;
  fields: Record<string, string>;
}

// ---------- venue names ----------

const VENUES: [RegExp, string][] = [
  [/\bneurips\b|\bnips\b|neural information processing systems/i, "Advances in Neural Information Processing Systems"],
  [/\bicml\b|international conference on machine learning/i, "International Conference on Machine Learning"],
  [/\biclr\b|international conference on learning representations/i, "International Conference on Learning Representations"],
  [/\bcorl\b|conference on robot learning/i, "Conference on Robot Learning"],
  [/\brss\b|robotics:? science and systems/i, "Robotics: Science and Systems"],
  [/\bicra\b|international conference on robotics and automation/i, "IEEE International Conference on Robotics and Automation"],
  [/\biros\b|intelligent robots and systems/i, "IEEE/RSJ International Conference on Intelligent Robots and Systems"],
  [/\bhri\b|human-robot interaction/i, "ACM/IEEE International Conference on Human-Robot Interaction"],
  [/\bcvpr\b|computer vision and pattern recognition/i, "IEEE/CVF Conference on Computer Vision and Pattern Recognition"],
  [/\biccv\b|international conference on computer vision/i, "IEEE/CVF International Conference on Computer Vision"],
  [/\beccv\b|european conference on computer vision/i, "European Conference on Computer Vision"],
  [/\bwacv\b|winter conference on applications of computer vision/i, "IEEE/CVF Winter Conference on Applications of Computer Vision"],
  [/\bbmvc\b|british machine vision conference/i, "British Machine Vision Conference"],
  [/\baaai\b/i, "AAAI Conference on Artificial Intelligence"],
  [/\bijcai\b|international joint conference on artificial intelligence/i, "International Joint Conference on Artificial Intelligence"],
  [/\baistats\b|artificial intelligence and statistics/i, "International Conference on Artificial Intelligence and Statistics"],
  [/\buai\b|uncertainty in artificial intelligence/i, "Conference on Uncertainty in Artificial Intelligence"],
  [/\bcolt\b|conference on learning theory/i, "Conference on Learning Theory"],
  [/\bl4dc\b|learning for dynamics and control/i, "Learning for Dynamics and Control Conference"],
  [/findings of (?:the )?(?:acl|emnlp|naacl|association for computational linguistics)/i, "Findings of the Association for Computational Linguistics"],
  [/\bemnlp\b|empirical methods in natural language processing/i, "Conference on Empirical Methods in Natural Language Processing"],
  [/\bnaacl\b|north american chapter of the association for computational linguistics/i, "Conference of the North American Chapter of the Association for Computational Linguistics"],
  [/\beacl\b|european chapter of the association for computational linguistics/i, "Conference of the European Chapter of the Association for Computational Linguistics"],
  [/\bcoling\b|international conference on computational linguistics/i, "International Conference on Computational Linguistics"],
  [/\bacl\b|annual meeting of the association for computational linguistics/i, "Annual Meeting of the Association for Computational Linguistics"],
  [/\bkdd\b|knowledge discovery and data mining/i, "ACM SIGKDD Conference on Knowledge Discovery and Data Mining"],
  [/\bsigir\b/i, "International ACM SIGIR Conference on Research and Development in Information Retrieval"],
  [/\bwww\b|the web conference|world wide web conference/i, "ACM Web Conference"],
  [/\bchi\b|human factors in computing systems/i, "CHI Conference on Human Factors in Computing Systems"],
  [/\buist\b|user interface software and technology/i, "ACM Symposium on User Interface Software and Technology"],
  [/\bcscw\b|computer[- ]supported cooperative work/i, "ACM Conference on Computer-Supported Cooperative Work and Social Computing"],
  [/\bfacct\b|fairness, accountability,? and transparency/i, "ACM Conference on Fairness, Accountability, and Transparency"],
  // journals
  [/\btmlr\b|transactions on machine learning research/i, "Transactions on Machine Learning Research"],
  [/\bjmlr\b|j\. ?mach\. ?learn\. ?res|journal of machine learning research/i, "Journal of Machine Learning Research"],
  [/\btpami\b|pattern anal(?:\.|ysis) (?:and |& )?mach(?:\.|ine) intell/i, "IEEE Transactions on Pattern Analysis and Machine Intelligence"],
  [/\bra-?l\b|robotics (?:and |& )?autom(?:\.|ation) lett/i, "IEEE Robotics and Automation Letters"],
  [/\bt-ro\b|ieee trans(?:\.|actions on) robotics/i, "IEEE Transactions on Robotics"],
  [/\bijrr\b|int(?:\.|ernational) j(?:\.|ournal of) robotics res/i, "The International Journal of Robotics Research"],
  [/\bijcv\b|int(?:\.|ernational) j(?:\.|ournal of) comput(?:\.|er) vis/i, "International Journal of Computer Vision"],
  [/^sci(?:\.|ence) robotics$/i, "Science Robotics"],
  [/^nat(?:\.|ure) mach(?:\.|ine) intell/i, "Nature Machine Intelligence"],
  [/^nat(?:\.|ure) commun/i, "Nature Communications"],
  [/^proc(?:\.|eedings of the) natl?\.? acad|\bpnas\b/i, "Proceedings of the National Academy of Sciences"],
  [/^artif(?:\.|icial) intell(?:\.|igence)?$/i, "Artificial Intelligence"],
  [/^exp(?:\.|erimental) brain res/i, "Experimental Brain Research"],
];

/** Full, uniform venue name: known acronyms spelled out, "Proceedings of the 40th …" and years dropped. */
export function canonicalVenue(raw: string | null | undefined): string {
  const s = (raw ?? "").replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  for (const [re, name] of VENUES) if (re.test(s)) return name;
  return s
    .replace(/^(?:in\s+)?proceedings\s+of\s+(?:the\s+)?/i, "")
    .replace(/\b\d+(?:st|nd|rd|th)\s+/gi, "")
    .replace(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+/gi, "")
    .replace(/\s*\((?:[A-Z][\w-]*\s*)?'?\d{2,4}\)\s*$/, "") // "(ICML 2023)" / "(2023)"
    .replace(/,?\s*(?:19|20)\d{2}\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const isArxivVenue = (v: string | null | undefined) => /\barxiv\b|\bcorr\b/i.test(v ?? "");

// ---------- authors ----------

const PARTICLES = new Set(["van", "von", "de", "der", "den", "da", "di", "del", "della", "du", "le", "la", "dos", "das", "ter", "ten", "bin", "al"]);

/** "Ashish Vaswani" → "Vaswani, Ashish"; "Ludwig van Beethoven" → "van Beethoven, Ludwig"; "Vaswani, A." stays. */
export function lastFirst(name: string): string {
  const n = name.replace(/\s+\d{4}$/, "").replace(/\s+/g, " ").trim(); // DBLP disambiguation "Jian Kim 0002"
  if (!n || n.includes(",") || /^\{.*\}$/.test(n)) return n;
  const parts = n.split(" ");
  if (parts.length === 1) return n;
  let i = parts.length - 1;
  while (i > 1 && PARTICLES.has(parts[i - 1].toLowerCase())) i--;
  return `${parts.slice(i).join(" ")}, ${parts.slice(0, i).join(" ")}`;
}

const lastName = (name: string) => {
  const lf = lastFirst(name);
  return (lf.includes(",") ? lf.split(",")[0] : lf).trim();
};

// ---------- key ----------

const STOP = new Set(["a", "an", "the", "on", "of", "for", "in", "to", "and", "with", "towards", "toward", "via", "from", "is", "are", "do", "does", "at", "by"]);

const ascii = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Google Scholar–style key: first author's last name + year + first meaningful title word (vaswani2017attention). */
export function makeKey(authors: string[], year: number | string | null, title: string): string {
  const who = ascii(lastName(authors[0] ?? "")) || "anon";
  const word = title
    .replace(/[{}]/g, "")
    .split(/[\s:—–-]+/)
    .map(ascii)
    .find((w) => w.length > 1 && !STOP.has(w));
  return `${who}${year ?? ""}${word ?? "paper"}`;
}

// ---------- writing ----------

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const pagesOf = (p: string | null | undefined) => (p ? tidy(p).replace(/\s*[-–—]+\s*/g, "--") : "");

export function styleBibtex(b: BibInput): string {
  const title = tidy(b.title).replace(/\.$/, "");
  const authors = b.authors.map(lastFirst).filter(Boolean).join(" and ");
  const year = b.year ? String(b.year) : "";
  const key = b.key || makeKey(b.authors, b.year, title);
  const venue = canonicalVenue(b.venue);
  let type = "article";
  const f: [string, string][] = [
    ["author", authors],
    ["title", title],
  ];
  switch (b.kind) {
    case "conference":
      type = "inproceedings";
      f.push(["booktitle", venue]);
      break;
    case "journal":
      f.push(["journal", venue], ["volume", tidy(b.volume ?? "")], ["number", tidy(b.number ?? "")], ["pages", pagesOf(b.pages)]);
      break;
    case "arxiv":
      f.push(["journal", b.arxivId ? `arXiv preprint arXiv:${b.arxivId.replace(/v\d+$/, "")}` : "arXiv preprint"]);
      break;
    case "openreview":
      f.push(["journal", "OpenReview"]);
      break;
    case "web":
      type = "misc";
      if (b.url) f.push(["howpublished", `\\url{${b.url}}`]);
      break;
  }
  f.push(["year", year]);
  const lines = f.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`);
  return `@${type}{${key},\n${lines.join(",\n")}\n}`;
}

// ---------- reading ----------

/** Parses one BibTeX entry; field names lower-cased, values without their outer braces / quotes. */
export function parseBibtex(raw: string): ParsedBib | null {
  const s = raw.trim();
  const head = /^@(\w+)\s*\{\s*([^,\s]*)\s*,/.exec(s);
  if (!head) return null;
  const fields: Record<string, string> = {};
  let i = head[0].length;
  while (i < s.length) {
    const name = /^\s*([A-Za-z][\w-]*)\s*=\s*/.exec(s.slice(i));
    if (!name) break;
    i += name[0].length;
    let value = "";
    if (s[i] === "{") {
      let depth = 0;
      const start = i;
      for (; i < s.length; i++) {
        if (s[i] === "{") depth++;
        else if (s[i] === "}" && --depth === 0) break;
      }
      value = s.slice(start + 1, i++);
    } else if (s[i] === '"') {
      const start = ++i;
      while (i < s.length && !(s[i] === '"' && s[i - 1] !== "\\")) i++;
      value = s.slice(start, i++);
    } else {
      const m = /^[^,}]+/.exec(s.slice(i));
      value = (m?.[0] ?? "").trim();
      i += m?.[0].length ?? 0;
    }
    fields[name[1].toLowerCase()] = tidy(value);
    const sep = /^\s*,?/.exec(s.slice(i));
    i += sep?.[0].length ?? 0;
  }
  return { type: head[1].toLowerCase(), key: head[2], fields };
}

export const splitAuthors = (s: string | undefined) =>
  (s ?? "")
    .split(/\s+and\s+/i)
    .map((a) => a.trim())
    .filter(Boolean);
