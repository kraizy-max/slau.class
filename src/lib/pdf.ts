// PDF downloads, made in the browser. jsPDF is loaded only when someone downloads.

import { ASSESSMENT_TYPE_LABEL } from '../../shared/academics';
import type { SessionUser, StudentAssessment, StudentUnitResult } from '../../shared/types';

const CRIMSON: [number, number, number] = [158, 11, 30];
const MARGIN = 44;

async function newDoc() {
  const { jsPDF } = await import('jspdf');
  return new jsPDF({ unit: 'pt', format: 'a4' });
}

type Doc = Awaited<ReturnType<typeof newDoc>>;

/** The parts of a jsPDF form field that the answer sheet sets. */
interface FormField {
  fieldName: string;
  multiline: boolean;
  fontSize: number;
  maxFontSize: number;
  value: string;
  defaultValue: string;
  Rect: number[];
}

async function logoData(): Promise<string | null> {
  try {
    const res = await fetch('/slau-logo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function header(doc: Doc, brand: string, title: string, subtitle: string): Promise<number> {
  const width = doc.internal.pageSize.getWidth();
  let y = 48;
  const logo = await logoData();
  doc.setFont('helvetica', 'bold');
  if (logo) {
    doc.addImage(logo, 'PNG', MARGIN, 28, 212, 36); // logo is 766 x 130
    y = 84;
  } else {
    doc.setFontSize(16);
    doc.setTextColor(...CRIMSON);
    doc.text(brand, MARGIN, y);
    y += 18;
  }
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(title, MARGIN, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, MARGIN, y);
  y += 10;
  doc.setDrawColor(...CRIMSON);
  doc.setLineWidth(1.2);
  doc.line(MARGIN, y, width - MARGIN, y);
  return y + 20;
}

function ensureSpace(doc: Doc, y: number, needed: number): number {
  if (y + needed > doc.internal.pageSize.getHeight() - 50) {
    doc.addPage();
    return 50;
  }
  return y;
}

function footer(doc: Doc, brand: string) {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`${brand} · Generated ${new Date().toLocaleString('en-UG', { dateStyle: 'medium', timeStyle: 'short', hour12: true })}`, MARGIN, height - 24);
    doc.text(`Page ${i} of ${pages}`, width - MARGIN, height - 24, { align: 'right' });
  }
}

function safeName(text: string) {
  return text.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export async function downloadResultsPdf(params: {
  brand: string;
  semester: string;
  user: SessionUser;
  programmeName: string;
  results: StudentUnitResult[];
  attendanceRate: number | null;
}) {
  const { brand, semester, user, results } = params;
  const doc = await newDoc();
  const width = doc.internal.pageSize.getWidth();
  let y = await header(doc, brand, 'Student Academic Results', `Statement of continuous assessment results · ${semester}`);

  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(`Name: ${user.displayName}`, MARGIN, y);
  doc.text(`Registration No: ${user.regNumber ?? '—'}`, width / 2, y);
  y += 15;
  doc.text(`Programme: ${params.programmeName}`, MARGIN, y);
  doc.text(`Year of study: ${user.yearOfStudy ?? '—'}`, width / 2, y);
  y += 15;
  doc.text(`Attendance: ${params.attendanceRate === null ? 'No sessions recorded' : `${params.attendanceRate}%`}`, MARGIN, y);
  y += 24;

  if (!results.length) {
    doc.text('No marks have been published yet.', MARGIN, y);
  }
  for (const unit of results) {
    y = ensureSpace(doc, y, 60);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`${unit.unitCode} — ${unit.unitTitle}`, MARGIN, y);
    doc.text(`${unit.percent ?? '—'}%  ${unit.letter ?? ''}`, width - MARGIN, y, { align: 'right' });
    y += 13;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`${unit.semesterName} · ${unit.credits} credit units`, MARGIN, y);
    y += 14;
    doc.setTextColor(51, 65, 85);
    for (const item of unit.items) {
      y = ensureSpace(doc, y, 14);
      doc.text(`${ASSESSMENT_TYPE_LABEL[item.type]}: ${item.title}`, MARGIN + 10, y);
      doc.text(`${item.score} / ${item.maxScore}  (${item.percent}%)  · weight ${item.weightPercent}%`, width - MARGIN, y, { align: 'right' });
      y += 13;
    }
    y += 10;
  }
  footer(doc, brand);
  doc.save(`${safeName(user.regNumber ?? user.displayName)}_results.pdf`);
}

export async function downloadAnswerSheetPdf(params: {
  brand: string;
  semester: string;
  user: SessionUser;
  assessment: StudentAssessment;
  instructions: string;
  answerText: string;
}) {
  const { brand, user, assessment } = params;
  const doc = await newDoc();
  const width = doc.internal.pageSize.getWidth();
  const textWidth = width - MARGIN * 2;
  let y = await header(
    doc,
    brand,
    `${ASSESSMENT_TYPE_LABEL[assessment.type]} answer sheet`,
    `${assessment.unitCode} — ${assessment.unitTitle} · ${params.semester}`
  );
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  doc.text(`Name: ${user.displayName}`, MARGIN, y);
  doc.text(`Registration No: ${user.regNumber ?? '—'}`, width / 2, y);
  y += 15;
  doc.text(`Assessment: ${assessment.title}`, MARGIN, y);
  doc.text(`Due: ${assessment.dueDate}`, width / 2, y);
  y += 24;

  const block = (title: string, body: string) => {
    y = ensureSpace(doc, y, 40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(title, MARGIN, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(51, 65, 85);
    for (const line of doc.splitTextToSize(body || '—', textWidth) as string[]) {
      y = ensureSpace(doc, y, 14);
      doc.text(line, MARGIN, y);
      y += 14;
    }
    y += 12;
  };
  block('Questions', params.instructions);

  // The answers are a real form field, so the student can click into the PDF and type
  // (or paste, where the lecturer allows it) and then save the file and upload it.
  y = ensureSpace(doc, y, 200);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Answers', MARGIN, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    assessment.allowCopyPaste ? 'Click the box and type, or paste your answers. Save the file, then upload it in the portal.' : 'Click the box and type your answers (pasting is not allowed for this assessment). Save the file, then upload it in the portal.',
    MARGIN,
    y + 12
  );
  y += 20;
  const pageHeight = doc.internal.pageSize.getHeight();
  const { jsPDF } = await import('jspdf');
  const TextField = (jsPDF as unknown as { AcroForm?: { TextField?: new () => FormField } }).AcroForm?.TextField;
  if (!TextField) {
    // Very unlikely: fall back to a plain page with ruled space for handwriting.
    doc.setDrawColor(203, 213, 225);
    doc.rect(MARGIN, y, textWidth, Math.max(180, pageHeight - y - 60));
    footer(doc, brand);
    doc.save(`${safeName(assessment.unitCode)}_${safeName(assessment.title)}_answers.pdf`);
    return;
  }
  const field = new TextField();
  field.fieldName = 'answers';
  field.multiline = true;
  field.maxFontSize = 11;
  field.fontSize = 11;
  field.value = params.answerText;
  field.defaultValue = params.answerText;
  field.Rect = [MARGIN, y, textWidth, Math.max(180, pageHeight - y - 60)];
  (doc as unknown as { addField: (f: FormField) => void }).addField(field);

  footer(doc, brand);
  doc.save(`${safeName(assessment.unitCode)}_${safeName(assessment.title)}_answers.pdf`);
}

/** A Word document (opens in Word) with the logo, the questions and room for the answers. */
export async function downloadAnswerSheetWord(params: { user: SessionUser; assessment: StudentAssessment; instructions: string; answerText: string }) {
  const { user, assessment, instructions, answerText } = params;
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  const logo = await logoData();
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>Answer sheet</title></head><body style="font-family:Calibri,Arial,sans-serif">
${logo ? `<img src="${logo}" width="320" height="54" alt="St. Lawrence University">` : '<h2>St. Lawrence University</h2>'}
<h2>${esc(assessment.unitCode)}: ${esc(assessment.title)}</h2>
<p><b>${esc(user.displayName)}</b> · ${esc(user.regNumber ?? '')} · Due ${esc(assessment.dueDate)} · Out of ${assessment.maxScore}</p>
<hr><h3>Questions</h3><p>${esc(instructions || 'Follow your lecturer’s instructions.')}</p>
<h3>Your answers</h3><p>${esc(answerText) || '(Type your answers here.)'}</p></body></html>`;
  const url = URL.createObjectURL(new Blob(['\ufeff', html], { type: 'application/msword' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName(user.regNumber ?? user.displayName)}_${safeName(assessment.title)}.doc`;
  a.click();
  URL.revokeObjectURL(url);
}
