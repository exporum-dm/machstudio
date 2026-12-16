import { COUNTRY_DIALS } from "@/lib/collect-country";
import { isValidCollectEmail } from "@/lib/collect-email";
import { localize, type CollectFormConfig } from "@/lib/collect-form-config";
import type { GroupIssue, GroupPerson } from "@/lib/collect-group";
import { h, clearNode } from "@/lib/dom/h";

type Member = GroupPerson & { sheetRow?: number };
const strings = {
  ko: {
    heading: "단체 참관등록", name: "단체명", visit: "관람 예정일", lead: "대표자", roster: "단체원 명단",
    add: "단체원 추가", remove: "삭제", template: "엑셀 양식", upload: "엑셀 명단 올리기",
    replace: "현재 명단을 엑셀 명단으로 바꿀까요?", reading: "명단을 읽는 중이에요.",
    uploaded: "명단을 불러왔어요. 아래에서 확인하고 수정할 수 있어요.", preview: "미리보기에서는 실제 접수·메일 발송을 하지 않아요.",
    submit: "단체 참관 신청", sending: "접수 중…", done: "단체 참관 신청이 접수됐어요.",
    failed: "요청을 처리하지 못했어요. 잠시 후 다시 시도해주세요.", consent: "단체원의 개인정보 제공 동의를 사전에 받았습니다.",
    fields: { lastName: "성", firstName: "이름", country: "국가", email: "이메일", phoneCountry: "국가번호", phone: "휴대폰", position: "직위·직책 (선택)", organization: "소속 (선택)" },
  },
  en: {
    heading: "Group registration", name: "Group name", visit: "Visit dates", lead: "Representative", roster: "Group members",
    add: "Add member", remove: "Remove", template: "Excel template", upload: "Upload Excel roster",
    replace: "Replace the current roster with this spreadsheet?", reading: "Reading the roster…",
    uploaded: "Roster imported. Review and edit the rows below.", preview: "Preview submissions do not save or send email.",
    submit: "Register group", sending: "Submitting…", done: "Your group registration is complete.",
    failed: "Could not complete the request. Please try again.", consent: "I have obtained consent from each group member to submit their information.",
    fields: { lastName: "Last name", firstName: "First name", country: "Country", email: "Email", phoneCountry: "Calling code", phone: "Mobile", position: "Position (optional)", organization: "Organization (optional)" },
  },
};

export function createGroupPanel(opts: { config: CollectFormConfig; sourceId: string; origin: string; locale: string; preview: boolean }) {
  const { config, sourceId, origin, locale, preview } = opts;
  const ko = locale === "ko";
  const copy = ko ? strings.ko : strings.en;
  const endpoint = `${origin}/api/collect/${encodeURIComponent(sourceId)}/group`;
  const selectionId = `msf-group-${sourceId}-${Math.random().toString(36).slice(2)}`;
  const submissionKey = globalThis.crypto?.randomUUID?.() ?? (
    Array.from(globalThis.crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, "0")).join("")
  );
  const controller = new AbortController();
  const dates = [...new Set([...config.eventInfo.eventDates, ...config.eventInfo.openingHours.map(row => row.date)])].sort();
  const selectedDates = new Set<string>();
  const empty = (): Member => ({
    lastName: "", firstName: "", country: config.validation.defaultCountry, email: "",
    phoneCountry: config.validation.defaultCountry, phone: "", position: "", organization: "",
  });
  const representative = empty();
  let members: Member[] = [empty()];
  let pending = false;
  let importing = false;
  const panel = h("form", { class: "msf-group", novalidate: true });
  const fields = h("fieldset", { class: "msf-group-fields" });
  const alert = h("p", { class: "msf-err", role: "alert" });
  const rowStatus = h("p", { class: "msf-group-hint", role: "status" });
  const roster = h("div", { class: "msf-group-rows" });
  const count = h("p", { class: "msf-group-hint", "aria-live": "polite" });
  const add = h("button", { type: "button", class: "msf-group-action" }, copy.add) as HTMLButtonElement;
  const submit = h("button", { class: "msf-submit", type: "submit" }, copy.submit) as HTMLButtonElement;
  const errors = new Map<string, { control: HTMLElement; note: HTMLElement }>();
  const consent: Record<string, boolean> = {};
  const labels = new Intl.DisplayNames([ko ? "ko" : "en"], { type: "region" });
  const countries = COUNTRY_DIALS.map(c => ({ ...c, name: labels.of(c.code) ?? c.name }));

  function field(key: string, label: string, control: HTMLElement) {
    const note = h("div", { class: "msf-err", id: `${selectionId}-${key}-err` });
    control.setAttribute("aria-describedby", note.id);
    const clear = () => {
      note.textContent = "";
      control.removeAttribute("aria-invalid");
    };
    control.addEventListener("input", clear);
    control.addEventListener("change", clear);
    errors.set(key, { control, note });
    if (control.tagName === "DIV") {
      const labelId = `${selectionId}-${key}-label`;
      control.setAttribute("aria-labelledby", labelId);
      control.setAttribute("role", "group");
      return h("div", { class: "msf-field" }, h("span", { class: "msf-label", id: labelId }, label), control, note);
    }
    return h("div", { class: "msf-field" }, h("label", { class: "msf-label" }, label, control), note);
  }

  function personFields(person: Member, key: string) {
    return (Object.keys(copy.fields) as Array<keyof GroupPerson>).map(name => {
      const countryField = name === "country" || name === "phoneCountry";
      if (countryField) {
        const select = h("select", { class: "msf-input" },
          h("option", { value: "" }, ko ? "선택해주세요" : "Select"),
          countries.map(c => h("option", { value: c.code }, name === "country" ? c.name : `+${c.dial} ${c.name}`)),
        ) as HTMLSelectElement;
        select.value = person[name];
        select.addEventListener("change", () => { person[name] = select.value; });
        return field(`${key}.${name}`, copy.fields[name], select);
      }
      const input = h("input", {
        class: "msf-input", type: name === "email" ? "email" : name === "phone" ? "tel" : "text",
        maxlength: name === "email" ? 254 : 120,
      }) as HTMLInputElement;
      input.value = person[name];
      input.addEventListener("input", () => {
        if (name === "phone") input.value = (input.value.trimStart().startsWith("+") ? "+" : "") + input.value.replace(/\D/g, "");
        person[name] = input.value;
      });
      return field(`${key}.${name}`, copy.fields[name], input);
    });
  }

  function updateCount() {
    const min = config.groupRegistration.minimum;
    count.textContent = ko ? `대표자 포함 ${members.length + 1}명 · 최소 ${min}명, 최대 100명`
      : `${members.length + 1} including the representative · ${min}–100 required`;
    add.disabled = members.length >= 99;
  }

  function renderMember(member: Member, index: number) {
    const remove = h("button", { type: "button", class: "msf-group-action", "aria-label": `${copy.remove} ${index + 1}`, onclick: () => {
      members.splice(index, 1);
      renderRoster();
      add.focus();
    } }, copy.remove);
    return h("section", { class: "msf-group-member" },
      h("div", { class: "msf-group-member-head" },
        h("strong", {}, `${ko ? "단체원" : "Member"} ${index + 1}${member.sheetRow ? (ko ? ` · 엑셀 ${member.sheetRow}행` : ` · Excel row ${member.sheetRow}`) : ""}`), remove),
      h("div", { class: "msf-group-grid" }, personFields(member, `members.${index}`)),
    );
  }

  function renderRoster() {
    for (const key of errors.keys()) if (key.startsWith("members.")) errors.delete(key);
    roster.replaceChildren(...members.map(renderMember));
    updateCount();
  }

  function applyIssues(issues: GroupIssue[]) {
    for (const item of errors.values()) { item.note.textContent = ""; item.control.removeAttribute("aria-invalid"); }
    let first: HTMLElement | undefined;
    alert.textContent = issues.filter(issue => !errors.has(issue.key)).map(issue => issue.message).join(" ");
    for (const issue of issues) {
      const entry = errors.get(issue.key);
      if (!entry) continue;
      entry.note.textContent = issue.message;
      entry.control.setAttribute("aria-invalid", "true");
      first ??= entry.control;
    }
    first?.focus();
  }

  const name = h("input", { class: "msf-input", maxlength: 120 }) as HTMLInputElement;
  let nameCheck = 0;
  name.addEventListener("input", () => { nameCheck++; });
  name.addEventListener("blur", async () => {
    const value = name.value.trim();
    if (!value || preview || pending) return;
    const revision = ++nameCheck;
    try {
      const response = await fetch(endpoint, {
        method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ checkName: value }),
      });
      if (response.ok && (await response.json()).exists && revision === nameCheck && !pending) {
        const entry = errors.get("name");
        if (entry) entry.note.textContent = ko ? "이미 등록된 단체명이에요." : "This group name is already registered.";
        name.setAttribute("aria-invalid", "true");
      }
    } catch { /* 최종 제출에서 다시 검사한다. */ }
  });
  const visits = h("div", { tabindex: "-1", class: "msf-group-choices" },
    dates.map(date => h("label", { class: "msf-check" }, h("input", { type: "checkbox", onchange: (event: Event) => {
      if ((event.target as HTMLInputElement).checked) selectedDates.add(date);
      else selectedDates.delete(date);
    } }), date)));
  const file = h("input", { type: "file", accept: ".xlsx", class: "msf-input", "aria-label": copy.upload }) as HTMLInputElement;
  file.addEventListener("change", async () => {
    const selected = file.files?.[0];
    file.value = "";
    if (!selected || pending || importing) return;
    if (preview) { rowStatus.textContent = copy.preview; return; }
    if (!/\.xlsx$/i.test(selected.name) || selected.size > 1_048_576) {
      rowStatus.textContent = ko ? "1MB 이하의 .xlsx 파일을 올려주세요." : "Upload an .xlsx file up to 1 MB.";
      return;
    }
    if (members.some(member => member.firstName || member.lastName || member.email || member.phone) && !window.confirm(copy.replace)) return;
    importing = true;
    (fields as HTMLFieldSetElement).disabled = true;
    rowStatus.textContent = copy.reading;
    try {
      const body = new FormData();
      body.append("roster", selected);
      const response = await fetch(endpoint, { method: "POST", body, credentials: "omit", signal: controller.signal });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.members)) { rowStatus.textContent = data.error || copy.failed; return; }
      members = data.members;
      renderRoster();
      rowStatus.textContent = copy.uploaded;
    } catch {
      if (!controller.signal.aborted) rowStatus.textContent = copy.failed;
    } finally {
      importing = false;
      (fields as HTMLFieldSetElement).disabled = false;
    }
  });
  add.addEventListener("click", () => {
    if (members.length >= 99) return;
    const member = empty();
    roster.appendChild(renderMember(member, members.length));
    members.push(member);
    updateCount();
    errors.get(`members.${members.length - 1}.lastName`)?.control.focus();
  });

  const consentRows = (["privacy", "thirdParty", "marketing", "membersConsent"] as const).flatMap(key => {
    const item = key === "membersConsent" ? undefined : config.consent[key];
    if (key !== "privacy" && key !== "membersConsent" && !item?.enabled) return [];
    const fallback = { privacy: ko ? "개인정보 수집·이용 동의" : "Personal data collection and use", thirdParty: ko ? "개인정보 제3자 제공 동의" : "Third-party provision of personal data", marketing: ko ? "마케팅 수신 동의 (선택)" : "Marketing consent (optional)", membersConsent: copy.consent }[key];
    const label = localize(item?.label, locale) || fallback;
    const checkbox = h("input", { type: "checkbox", onchange: (event: Event) => {
      consent[key === "membersConsent" ? "members" : key] = (event.target as HTMLInputElement).checked;
    } });
    const body = localize(item?.body, locale);
    const row = field(key, label, checkbox);
    row.classList.add("msf-group-consent");
    if (item?.bodyFormat === "link" && item.linkUrl) return [row,
      h("a", { href: item.linkUrl, target: "_blank", rel: "noopener noreferrer" }, ko ? "약관 링크" : "Terms link")];
    return body ? [row, h("details", {}, h("summary", {}, ko ? "약관 보기" : "Read terms"),
      h("div", { class: "msf-group-terms" }, body))] : [row];
  });

  const honeypot = h("input", { type: "text", name: "website", tabindex: "-1", autocomplete: "off", hidden: true }) as HTMLInputElement;
  fields.append(
    h("h2", { class: "msf-event-title" }, copy.heading),
    ...consentRows,
    h("div", { class: "msf-group-grid" }, field("name", copy.name, name), dates.length ? field("visitDates", copy.visit, visits) : null),
    h("h3", {}, copy.lead), h("div", { class: "msf-group-grid" }, personFields(representative, "representative")),
    h("div", { class: "msf-group-member-head" }, h("h3", {}, copy.roster), add), count,
    h("div", { class: "msf-group-tools" },
      preview ? null : h("a", { href: endpoint, download: "단체원_명단_템플릿.xlsx" }, copy.template),
      h("label", { class: "msf-field" }, copy.upload, file)),
    rowStatus, roster, honeypot, alert, submit,
  );
  panel.appendChild(fields);
  renderRoster();

  panel.addEventListener("submit", async event => {
    event.preventDefault();
    if (pending || importing) return;
    applyIssues([]);
    if (preview) { alert.textContent = copy.preview; return; }
    const localIssues: GroupIssue[] = [];
    if (!name.value.trim()) localIssues.push({ key: "name", message: ko ? "단체명을 입력해주세요." : "Enter a group name." });
    if (dates.length && !selectedDates.size) localIssues.push({ key: "visitDates", message: ko ? "관람 예정일을 선택해주세요." : "Choose your visit dates." });
    for (const [key, checked, required] of [
      ["privacy", consent.privacy, true], ["thirdParty", consent.thirdParty, config.consent.thirdParty.enabled],
      ["membersConsent", consent.members, true],
    ] as const) {
      if (required && !checked) localIssues.push({ key, message: ko ? "필수 동의 항목을 확인해주세요." : "Please confirm the required consent." });
    }
    if (members.length + 1 < config.groupRegistration.minimum) {
      localIssues.push({ key: "members", message: ko ? `대표자 포함 ${config.groupRegistration.minimum}명 이상 입력해주세요.`
        : `Enter at least ${config.groupRegistration.minimum} people including the representative.` });
    }
    const emailSet = new Set<string>();
    [representative, ...members].forEach((person, index) => {
      const key = index ? `members.${index - 1}` : "representative";
      for (const fieldName of ["lastName", "firstName", "country", "phoneCountry"] as const) {
        if (!person[fieldName].trim()) localIssues.push({
          key: `${key}.${fieldName}`, message: ko ? "필수 항목을 확인해주세요." : "Complete this required field.",
        });
      }
      const email = person.email.trim().toLowerCase();
      if (!isValidCollectEmail(email)) localIssues.push({
        key: `${key}.email`, message: ko ? "이메일 주소를 확인해주세요." : "Check the email address.",
      });
      else if (emailSet.has(email)) localIssues.push({
        key: `${key}.email`, message: ko ? "명단에서 이미 입력한 이메일이에요." : "This email is already in the roster.",
      });
      emailSet.add(email);
      if (person.phone.replace(/\D/g, "").length < 5) localIssues.push({
        key: `${key}.phone`, message: ko ? "휴대폰 번호를 확인해주세요." : "Check the mobile number.",
      });
    });
    if (localIssues.length) { applyIssues(localIssues); return; }
    pending = true;
    (fields as HTMLFieldSetElement).disabled = true;
    submit.textContent = copy.sending;
    try {
      const response = await fetch(endpoint, {
        method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ submissionKey, name: name.value, visitDates: [...selectedDates], representative, members, consent, _hp: honeypot.value }),
      });
      const data = await response.json();
      if (!response.ok) {
        (fields as HTMLFieldSetElement).disabled = false;
        if (Array.isArray(data.issues)) applyIssues(data.issues);
        else alert.textContent = data.error || copy.failed;
        return;
      }
      clearNode(panel);
      panel.appendChild(h("div", { class: "msf-done", role: "status" },
        h("h2", { class: "msf-done-title" }, copy.done), h("p", {}, name.value),
        h("p", {}, ko ? `대표자 포함 ${data.count}명` : `${data.count} including the representative`),
        [...selectedDates].length ? h("p", {}, [...selectedDates].sort().join(" · ")) : null));
    } catch {
      if (!controller.signal.aborted) alert.textContent = copy.failed;
    } finally {
      pending = false;
      (fields as HTMLFieldSetElement).disabled = false;
      submit.textContent = copy.submit;
    }
  });
  return { panel, destroy: () => controller.abort() };
}
