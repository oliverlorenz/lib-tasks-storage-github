import { describe, expect, test } from 'vitest';
import { mockDescription, mockMetadata } from './issue-metadata.mocks.js';
import { IssueMetadataService } from './issue-metadata.service.js';

const service = IssueMetadataService.createInstance();

describe('IssueMetadataService', () => {
  describe('buildIssueBody', () => {
    test('appends the metadata block after the description', () => {
      const body = service.buildIssueBody('Hello', { id: 'a' });

      expect(body).toBe('Hello\n\n<!-- lib-tasks:meta\n{"id":"a"}\n-->');
    });

    test('renders only the metadata block when the description is undefined', () => {
      const body = service.buildIssueBody(undefined, { id: 'a' });

      expect(body).toBe('<!-- lib-tasks:meta\n{"id":"a"}\n-->');
    });

    test('renders only the metadata block when the description is blank', () => {
      const body = service.buildIssueBody('  \n', { id: 'a' });

      expect(body).toBe('<!-- lib-tasks:meta\n{"id":"a"}\n-->');
    });

    test('serializes dates as tagged ISO-8601 strings', () => {
      const body = service.buildIssueBody(undefined, {
        startDate: new Date('2026-11-20T08:00:00.000Z'),
      });

      expect(body).toContain('{"startDate":{"$date":"2026-11-20T08:00:00.000Z"}}');
    });

    test('escapes double dashes so values cannot close the HTML comment early', () => {
      const body = service.buildIssueBody(undefined, { label: 'a --> b' });

      expect(body).not.toContain('a -->');
      expect(service.extractMetadata(body)).toEqual({ label: 'a --> b' });
    });
  });

  describe('parseIssueBody', () => {
    test('round-trips description and metadata including Date instances', () => {
      const body = service.buildIssueBody(mockDescription, mockMetadata);

      const parsed = service.parseIssueBody(body);

      expect(parsed).toEqual({ description: mockDescription, metadata: mockMetadata });
      expect(parsed.metadata?.startDate).toBeInstanceOf(Date);
    });

    test('returns the complete body as description when there is no metadata block', () => {
      const parsed = service.parseIssueBody('Just a normal issue.');

      expect(parsed).toEqual({ description: 'Just a normal issue.' });
    });

    test('returns an empty result for a null body', () => {
      const parsed = service.parseIssueBody(null);

      expect(parsed).toEqual({});
    });

    test('omits the description when the body consists of the metadata block only', () => {
      const parsed = service.parseIssueBody(service.buildIssueBody(undefined, { id: 'a' }));

      expect(parsed).toEqual({ metadata: { id: 'a' } });
    });

    test('treats invalid JSON like a missing metadata block', () => {
      const body = 'Text\n\n<!-- lib-tasks:meta\n{not json\n-->';

      const parsed = service.parseIssueBody(body);

      expect(parsed).toEqual({ description: body });
    });

    test('treats a non-object JSON value like a missing metadata block', () => {
      const body = '<!-- lib-tasks:meta\n[1,2]\n-->';

      const parsed = service.parseIssueBody(body);

      expect(parsed).toEqual({ description: body });
    });

    test('parses bodies with Windows line endings as produced by the GitHub web editor', () => {
      const body = 'Text\r\n\r\n<!-- lib-tasks:meta\r\n{"id":"a"}\r\n-->\r\n';

      const parsed = service.parseIssueBody(body);

      expect(parsed).toEqual({ description: 'Text', metadata: { id: 'a' } });
    });

    test('keeps objects that only look like tagged dates but are invalid', () => {
      const body =
        '<!-- lib-tasks:meta\n{"a":{"$date":"nope"},"b":{"$date":"2026-01-01","x":1}}\n-->';

      const parsed = service.parseIssueBody(body);

      expect(parsed.metadata).toEqual({ a: { $date: 'nope' }, b: { $date: '2026-01-01', x: 1 } });
    });
  });

  describe('extractMetadata', () => {
    test('returns undefined when the body has no metadata block', () => {
      const metadata = service.extractMetadata('No metadata here');

      expect(metadata).toBeUndefined();
    });
  });

  describe('extractMetadataOrFail', () => {
    test('returns the metadata when present', () => {
      const metadata = service.extractMetadataOrFail(service.buildIssueBody('x', { id: 'a' }));

      expect(metadata).toEqual({ id: 'a' });
    });

    test('throws a descriptive error when the body has no metadata block', () => {
      expect(() => service.extractMetadataOrFail('No metadata here')).toThrow(
        'Failed to extract metadata: issue body contains no valid "lib-tasks:meta" block',
      );
    });
  });
});
