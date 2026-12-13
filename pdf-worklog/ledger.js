
(() => {
  "use strict";

  const clean = value => String(value ?? "").trim();
  const nameKey = value => clean(value).normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
  const grades = new Map([["조공", "helper"], ["준기공", "semi"], ["기공", "skilled"]]);

  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    if (year === 0 || month < 1 || month > 12 || day < 1) return false;
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const lastDay = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day <= lastDay[month - 1];
  }

  function validUnits(value) {
    const text = clean(value).normalize("NFKC");
    return text === "" || (/^\d*\.?\d+$/.test(text) && Number(text) <= Number.MAX_SAFE_INTEGER);
  }

  function unitText(value) {
    const text = clean(value).normalize("NFKC");
    if (!text) return "";
    const [whole, fraction = ""] = text.split(".");
    const decimals = fraction.replace(/0+$/, "");
    return String(Number(whole)) + (decimals ? "." + decimals : "");
  }

  // Compare the person, trade grade, work and units, ignoring scan provenance.
  function fingerprint(row) {
    return JSON.stringify([row.date, row.number, nameKey(row.team), nameKey(row.worker),
      nameKey(row.zone), nameKey(row.task), nameKey(row.grade), row.units, nameKey(row.checker)]);
  }

  function selectWorkers(pages, start, end) {
    const issues = [], conflicts = [];
    let duplicates = 0;
    const byPerson = new Map();
    for (const page of pages) {
      const date = clean(page.date), source = clean(page.source) || clean(page.id);
      const number = Number(page.number), team = clean(page.team);
      if (!validDate(date)) {
        issues.push(source + " · 작업일을 확인해 주세요. 이 쪽의 집계를 보류했습니다.");
        continue;
      }
      if ((start && date < start) || (end && date > end)) continue;
      if (!Number.isInteger(number) || number < 1 || number > 30) {
        issues.push(date + " " + source + " · 팀 번호를 확인해 주세요. 이 쪽의 집계를 보류했습니다.");
        continue;
      }
      for (const [index, item] of page.workers.entries()) {
        const worker = clean(item.worker);
        if (!worker) {
          issues.push(date + " " + source + " " + (index + 1) + "행 · 작업자명 확인 전까지 집계를 보류합니다.");
          continue;
        }
        const grade = clean(item.grade), valid = validUnits(item.units);
        const row = {date, number, team, source, pageId:page.id, worker, zone:clean(item.zone), task:clean(item.task),
          grade, units:valid ? unitText(item.units) : clean(item.units), checker:clean(item.checker)};
        const id = date + "/" + nameKey(worker);
        if (!byPerson.has(id)) byPerson.set(id, []);
        byPerson.get(id).push(row);
      }
    }
    const workers = [];
    for (const rows of byPerson.values()) {
      const first = rows[0];
      const label = first.date + " " + first.worker;
      if (rows.length > 1) {
        const keys = new Set(rows.map(fingerprint));
        if (keys.size > 1) {
          const sources = [...new Set(rows.map(r => r.source + " 팀" + r.number))].join(" / ");
          const pageIds = [...new Set(rows.map(r => r.pageId))];
          const message = label + " · 이름이 같고 기록이 달라 " + rows.length +
            "행의 집계를 보류했습니다. 동명이인은 이름에 구분 표시를 넣어 주세요. (" + sources + ")";
          issues.push(message);
          conflicts.push({date:first.date, worker:first.worker, pageIds, message});
          continue;
        }
        duplicates += rows.length - 1;
      }
      if (!validUnits(first.units)) {
        issues.push(label + " · " + first.source + "의 공수 값을 확인해 주세요. 이 행은 집계를 보류했습니다.");
        continue;
      }
      if (first.grade && !grades.has(nameKey(first.grade))) {
        issues.push(label + " · " + first.source + "의 인정등급을 판독할 수 없어 미분류로 반영했습니다.");
      }
      workers.push(first);
    }
    workers.sort((a,b) => a.date.localeCompare(b.date) || a.number - b.number);
    return {workers, duplicates, issues, conflicts};
  }

  function groupBy(rows, field) {
    const groups = new Map();
    for (const row of rows) {
      const key = row[field];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    return groups;
  }

  function totals(rows) {
    const result = {count:rows.length, helper:0, semi:0, skilled:0, unknown:0, units:0, missingUnits:0};
    // Add decimal units as scaled integers; 0.1 + 0.2 must export as 0.3.
    let amount = 0n, scale = 0;
    for (const row of rows) {
      result[grades.get(nameKey(row.grade)) || "unknown"]++;
      if (row.units === "") {
        result.missingUnits++;
        continue;
      }
      const [whole, fraction = ""] = row.units.split(".");
      if (fraction.length > scale) {
        amount *= 10n ** BigInt(fraction.length - scale);
        scale = fraction.length;
      }
      amount += BigInt(whole + fraction.padEnd(scale, "0"));
    }
    result.units = Number(amount.toString() + "e-" + scale);
    return result;
  }

  function teamRows(rows) {
    const groups = groupBy(rows, "number");
    const teams = [];
    for (const [number, members] of groups) {
      const names = new Map();
      for (const {team} of members) {
        const key = nameKey(team);
        if (key && !names.has(key)) names.set(key, team);
      }
      teams.push({number, team:[...names.values()].join(" / "), ...totals(members)});
    }
    return teams.sort((a,b) => a.number - b.number);
  }

  function build(pages, {start = "", end = ""} = {}) {
    if ((start && !validDate(start)) || (end && !validDate(end)) || (start && end && start > end)) {
      throw new Error("조회기간의 시작일과 종료일을 확인해 주세요.");
    }
    const {workers, duplicates, issues, conflicts} = selectWorkers(pages, start, end);
    const days = [];
    for (const [date, members] of groupBy(workers, "date")) {
      days.push({date, teams:teamRows(members), total:totals(members)});
    }
    return {days, teams:teamRows(workers), total:totals(workers), workers, issues, duplicates, conflicts};
  }

  function csvCell(value) {
    let text = String(value ?? "");
    if (/^[\s\uFEFF]*[=+@-]/u.test(text.normalize("NFKC"))) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function fields(stats) {
    const units = stats.missingUnits === stats.count ? "" : stats.units;
    return [stats.count, stats.helper, stats.semi, stats.skilled, stats.unknown, units, stats.missingUnits];
  }

  function csv(result, kind) {
    const output = [];
    const append = (...cells) => output.push(cells.map(csvCell).join(","));
    const metrics = ["조공", "준기공", "기공", "등급 미분류", "기재 공수 합계", "공수 미기재 인원"];
    if (kind === "workers") {
      append("작업일", "팀명", "팀이름", "작업자", "담당 구간", "실제 작업", "인정등급", "공수", "확인자", "원문 출처");
      for (const r of result.workers) {
        append(r.date, "팀" + r.number, r.team, r.worker, r.zone, r.task, r.grade, r.units, r.checker, r.source);
      }
    } else if (kind === "daily") {
      append("날짜", "팀명", "팀이름", "총원", ...metrics);
      for (const day of result.days) {
        for (const team of day.teams) append(day.date, "팀" + team.number, team.team, ...fields(team));
        append(day.date, "소계", "", ...fields(day.total));
      }
    } else if (kind === "period") {
      append("팀명", "팀이름", "누계(연인원)", ...metrics);
      for (const team of result.teams) append("팀" + team.number, team.team, ...fields(team));
      append("전체 합계", "", ...fields(result.total));
    } else throw new Error("내보낼 통계 종류를 확인해 주세요.");
    return output.join("\r\n");
  }

  globalThis.LogLedger = {build, csv, validDate, validUnits, nameKey};
})();

