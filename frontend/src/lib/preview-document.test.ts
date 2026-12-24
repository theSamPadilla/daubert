/** @jest-environment jsdom */
import { strToU8, zipSync } from 'fflate';
import { delimited, officePreview } from './preview-document';

it('preserves exact CSV strings, quoted data and multiline cells without evaluating formulas', () => {
  const doc = delimited('id,notes,formula\n001,"first,\nsecond",=2+2', false);
  if (doc.kind !== 'workbook') throw new Error();
  expect(doc.sheet(0).rows[1]).toEqual(['001', 'first,\nsecond', '=2+2']);
});

it('keeps Word content inert, skips unrelated archive entries, and rejects external entities', () => {
  const docx = (xml: string) => zipSync({ 'word/document.xml': strToU8(xml), 'other.xml': strToU8('ignore') });
  const doc = officePreview(docx('<w:doc xmlns:w="word"><w:p><w:t>&lt;b&gt;safe&lt;/b&gt;</w:t></w:p></w:doc>'), 'docx');
  expect(doc).toEqual({ kind: 'text', text: '<b>safe</b>' });
  expect(() => officePreview(docx('<!DOCTYPE doc><doc/>'), 'docx')).toThrow();
});

it('limits highly compressed Office parts before expanding them', () => {
  const bytes = zipSync({ 'word/document.xml': strToU8('A'.repeat(200000)) });
  expect(() => officePreview(bytes, 'docx')).toThrow(/too large/);
});
