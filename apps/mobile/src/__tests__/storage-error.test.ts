import { storageError } from '@/lib/storage-error';

describe('storageError', () => {
  it("keeps the storage service's own error code and message", () => {
    const body =
      '<?xml version="1.0" encoding="UTF-8"?><Error><Code>InvalidArgument</Code><Message>Credential access key has length 40, should be 32</Message></Error>';
    expect(storageError('upload', 400, body)).toBe(
      'upload: 400 InvalidArgument (Credential access key has length 40, should be 32)',
    );
  });

  it('falls back to the status when the body says nothing useful', () => {
    expect(storageError('upload', 502, '<html>Bad gateway</html>')).toBe('upload: 502');
  });
});
