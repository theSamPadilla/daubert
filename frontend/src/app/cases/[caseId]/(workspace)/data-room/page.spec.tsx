/**
 * @jest-environment jsdom
 */
import React from 'react';
import { strToU8, zipSync } from 'fflate';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { DataRoomContents, DataRoomFile, DataRoomFolder } from '@/lib/api-client';

// --- Mock next/navigation ------------------------------------------------
jest.mock('next/navigation', () => ({
  useParams: () => ({ caseId: 'case-123' }),
}));

// --- Mock CaseContext -------------------------------------------------------
// We re-mock per test via the mockViewerRole variable below.
let mockViewerRole: string | null = 'owner';

jest.mock('@/contexts/CaseContext', () => ({
  useCaseContext: () => ({ viewerRole: mockViewerRole }),
}));

// --- Mock api-client -------------------------------------------------------
const mockDataRoomContents = jest.fn<Promise<DataRoomContents>, [string, (string | null)?]>();
const mockDataRoomDeleteFile = jest.fn<Promise<void>, [string, string]>();
const mockDataRoomDownload = jest.fn<Promise<void>, [string, string, string]>();
const mockDataRoomPreview = jest.fn();
const mockDataRoomUpload = jest.fn();
const mockDataRoomImportFromDrive = jest.fn();
const mockDataRoomExportToDrive = jest.fn();
const mockDataRoomCreateFolder = jest.fn();
const mockDataRoomDeleteFolder = jest.fn();
const mockDataRoomMoveFile = jest.fn();
const mockDataRoomMoveFolder = jest.fn();

jest.mock('@/lib/api-client', () => ({
  apiClient: {
    dataRoomContents: (...args: [string, (string | null)?]) => mockDataRoomContents(...args),
    dataRoomDeleteFile: (...args: [string, string]) => mockDataRoomDeleteFile(...args),
    dataRoomDownload: (...args: [string, string, string]) => mockDataRoomDownload(...args),
    dataRoomPreview: (...args: unknown[]) => mockDataRoomPreview(...args),
    dataRoomUpload: (...args: unknown[]) => mockDataRoomUpload(...args),
    dataRoomImportFromDrive: (...args: unknown[]) => mockDataRoomImportFromDrive(...args),
    dataRoomExportToDrive: (...args: unknown[]) => mockDataRoomExportToDrive(...args),
    dataRoomCreateFolder: (...args: unknown[]) => mockDataRoomCreateFolder(...args),
    dataRoomDeleteFolder: (...args: unknown[]) => mockDataRoomDeleteFolder(...args),
    dataRoomMoveFile: (...args: unknown[]) => mockDataRoomMoveFile(...args),
    dataRoomMoveFolder: (...args: unknown[]) => mockDataRoomMoveFolder(...args),
  },
}));

// --- Mock google-picker ----------------------------------------------------
const mockPickDriveFiles = jest.fn();
const mockPickDriveFolderForExport = jest.fn();
jest.mock('@/lib/google-picker', () => ({
  pickDriveFiles: (...args: unknown[]) => mockPickDriveFiles(...args),
  pickDriveFolderForExport: (...args: unknown[]) => mockPickDriveFolderForExport(...args),
}));

// --- Mock PageHeader / UserMenu / Loader (minimal stubs) ------------------
jest.mock('@/components/Common/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <div data-testid="page-header">{title}</div>,
}));
jest.mock('@/components/Auth/UserMenu', () => ({
  __esModule: true,
  default: () => <div data-testid="user-menu" />,
}));
jest.mock('@/components/Common/Loader', () => ({
  Loader: () => <div data-testid="loader" />,
}));

// --- Fake files ------------------------------------------------------------
const FAKE_FILES: DataRoomFile[] = [
  {
    id: 'file-1',
    name: 'contract.pdf',
    mimeType: 'application/pdf',
    size: '204800',
    uploadedByUserId: 'user-abc',
    createdAt: '2024-01-15T12:00:00Z',
  },
  {
    id: 'file-2',
    name: 'evidence.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    size: '51200',
    uploadedByUserId: 'user-abc',
    createdAt: '2024-01-16T09:30:00Z',
  },
];

const FAKE_FOLDER: DataRoomFolder = {
  id: 'folder-1',
  caseId: 'case-123',
  parentFolderId: null,
  name: 'Discovery',
  createdByUserId: 'user-abc',
  createdAt: '2024-01-10T08:00:00Z',
};

const contents = (over: Partial<DataRoomContents> = {}): DataRoomContents => ({
  breadcrumb: [],
  folders: [],
  files: FAKE_FILES,
  ...over,
});

// Import the page AFTER all mocks are set up
import DataRoomPage from './page';
import { ConfirmProvider } from '@/components/Common/ConfirmProvider';

// Render the page inside the real ConfirmProvider so useConfirm() resolves.
const renderPage = () =>
  render(
    <ConfirmProvider>
      <DataRoomPage />
    </ConfirmProvider>,
  );

// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  mockViewerRole = 'owner';
  mockDataRoomContents.mockResolvedValue(contents());
  mockDataRoomDeleteFile.mockResolvedValue(undefined);
  mockDataRoomDownload.mockResolvedValue(undefined);
  mockPickDriveFiles.mockResolvedValue({ accessToken: 't', fileIds: ['a', 'b'] });
  mockDataRoomImportFromDrive.mockResolvedValue({ imported: FAKE_FILES, failed: [] });
  mockPickDriveFolderForExport.mockResolvedValue({ accessToken: 'tok', destinationFolderId: 'folderX' });
  mockDataRoomExportToDrive.mockResolvedValue({ exported: [], failed: [] });
  mockDataRoomCreateFolder.mockResolvedValue(FAKE_FOLDER);
  mockDataRoomDeleteFolder.mockResolvedValue(undefined);
  mockDataRoomMoveFile.mockResolvedValue(undefined);
  mockDataRoomMoveFolder.mockResolvedValue(undefined);
});

describe('DataRoomPage', () => {
  // (a) Both file names render after load
  it('renders both file names after load', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByText('contract.pdf')).toBeTruthy();
      expect(screen.getByText('evidence.xlsx')).toBeTruthy();
    });
  });

  // (b) For an owner/editor, delete control exists and clicking calls dataRoomDeleteFile
  it('shows delete controls for owner and calls dataRoomDeleteFile with correct fileId', async () => {
    mockViewerRole = 'owner';
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    const deleteButtons = screen.getAllByTitle('Delete');
    expect(deleteButtons.length).toBe(2);

    // Click the delete button for the first file (file-1)
    fireEvent.click(deleteButtons[0]);

    // Confirm in the reusable modal (icon buttons carry no text, so the
    // "Delete" text node uniquely identifies the modal's confirm button).
    await waitFor(() => expect(screen.getByText('Delete file?')).toBeTruthy());
    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => {
      expect(mockDataRoomDeleteFile).toHaveBeenCalledWith('case-123', 'file-1');
    });
  });

  it('shows upload control for editor', async () => {
    mockViewerRole = 'editor';
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    expect(screen.getByText('Upload files')).toBeTruthy();
    expect(screen.getByText('Upload folder')).toBeTruthy();
    // The folder button drives a directory picker.
    expect(screen.getByTestId('upload-folder-input').hasAttribute('webkitdirectory')).toBe(true);
  });

  // (c) For a viewer, no upload/delete controls but download is available
  it('shows no upload/delete controls for viewer but download is available', async () => {
    mockViewerRole = 'viewer';
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    expect(screen.queryByText('Upload files')).toBeNull();
    expect(screen.queryByText('Upload folder')).toBeNull();
    expect(screen.queryByTitle('Delete')).toBeNull();

    const downloadButtons = screen.getAllByTitle('Download');
    expect(downloadButtons.length).toBe(2);
  });

  // Empty state
  it('shows empty state when no files', async () => {
    mockDataRoomContents.mockResolvedValue(contents({ files: [], folders: [] }));
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/No files yet/)).toBeTruthy();
    });
  });

  // Empty state with upload hint for mutators
  it('shows upload hint in empty state for owner', async () => {
    mockDataRoomContents.mockResolvedValue(contents({ files: [], folders: [] }));
    mockViewerRole = 'owner';
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Drag files or whole folders anywhere here to upload/)).toBeTruthy();
    });
  });

  // Drag-and-drop: files dropped onto the surface upload to the current folder
  it('uploads files dropped onto the surface for a mutator', async () => {
    mockDataRoomUpload.mockResolvedValue(undefined);
    mockViewerRole = 'editor';
    const { container } = renderPage();
    await waitFor(() => expect(mockDataRoomContents).toHaveBeenCalled());

    const dropzone = container.querySelector('.overflow-y-auto') as HTMLElement;
    const file = new File(['hello'], 'draft.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    fireEvent.drop(dropzone, { dataTransfer: { files: [file], types: ['Files'] } });

    await waitFor(() => expect(mockDataRoomUpload).toHaveBeenCalledTimes(1));
    // Second positional arg is the File; last is the target folder id (null at root).
    expect(mockDataRoomUpload.mock.calls[0][1]).toBe(file);
    expect(mockDataRoomUpload.mock.calls[0][3]).toBeNull();
  });

  // Viewers cannot upload — dropping is a no-op
  it('does not upload on drop for viewers', async () => {
    mockViewerRole = 'viewer';
    const { container } = renderPage();
    await waitFor(() => expect(mockDataRoomContents).toHaveBeenCalled());

    const dropzone = container.querySelector('.overflow-y-auto') as HTMLElement;
    const file = new File(['x'], 'x.txt', { type: 'text/plain' });
    fireEvent.drop(dropzone, { dataTransfer: { files: [file], types: ['Files'] } });

    // give any async handler a chance to (not) fire
    await Promise.resolve();
    expect(mockDataRoomUpload).not.toHaveBeenCalled();
  });

  // Folder upload recreates the tree: each folder is created under its parent's
  // new id, and each file lands in the folder it came from.
  const createFolderEchoingIds = () =>
    mockDataRoomCreateFolder.mockImplementation(
      async (_caseId: string, name: string, parentFolderId: string | null) => ({
        ...FAKE_FOLDER,
        id: `id-${name}`,
        name,
        parentFolderId,
      }),
    );
  const uploadsByName = () =>
    Object.fromEntries(
      mockDataRoomUpload.mock.calls.map((c) => [(c[1] as File).name, c[3] as string | null]),
    );

  it('uploads a picked folder with its structure', async () => {
    createFolderEchoingIds();
    mockDataRoomUpload.mockResolvedValue(undefined);
    renderPage();
    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    const withPath = (name: string, path: string) => {
      const f = new File(['x'], name);
      Object.defineProperty(f, 'webkitRelativePath', { value: path });
      return f;
    };
    fireEvent.change(screen.getByTestId('upload-folder-input'), {
      target: {
        files: [
          withPath('a.pdf', 'Evidence/a.pdf'),
          withPath('b.csv', 'Evidence/Bank/b.csv'),
          withPath('.DS_Store', 'Evidence/.DS_Store'),
        ],
      },
    });

    await waitFor(() => expect(mockDataRoomUpload).toHaveBeenCalledTimes(2));
    expect(mockDataRoomCreateFolder.mock.calls.map((c) => c.slice(1))).toEqual([
      ['Evidence', null],
      ['Bank', 'id-Evidence'],
    ]);
    expect(uploadsByName()).toEqual({ 'a.pdf': 'id-Evidence', 'b.csv': 'id-Bank' });
  });

  it('uploads a dropped folder with its structure', async () => {
    createFolderEchoingIds();
    mockDataRoomUpload.mockResolvedValue(undefined);
    const { container } = renderPage();
    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    const fileEntry = (name: string) => ({
      isFile: true,
      isDirectory: false,
      name,
      file: (ok: (f: File) => void) => ok(new File(['x'], name)),
    });
    const dirEntry = (name: string, children: unknown[]) => ({
      isFile: false,
      isDirectory: true,
      name,
      createReader: () => {
        let read = false;
        return {
          readEntries: (ok: (b: unknown[]) => void) => {
            ok(read ? [] : children);
            read = true;
          },
        };
      },
    });
    const dropped = dirEntry('Evidence', [fileEntry('a.pdf'), dirEntry('Bank', [fileEntry('b.csv')])]);

    const dropzone = container.querySelector('.overflow-y-auto') as HTMLElement;
    fireEvent.drop(dropzone, {
      dataTransfer: {
        types: ['Files'],
        files: [],
        items: [{ kind: 'file', webkitGetAsEntry: () => dropped, getAsFile: () => null }],
      },
    });

    await waitFor(() => expect(mockDataRoomUpload).toHaveBeenCalledTimes(2));
    expect(mockDataRoomCreateFolder.mock.calls.map((c) => c.slice(1))).toEqual([
      ['Evidence', null],
      ['Bank', 'id-Evidence'],
    ]);
    expect(uploadsByName()).toEqual({ 'a.pdf': 'id-Evidence', 'b.csv': 'id-Bank' });
  });

  // One bad file doesn't stop the batch; the banner names what failed.
  it('keeps going past a failed file and reports it', async () => {
    mockDataRoomUpload
      .mockRejectedValueOnce(new Error('File exceeds 50MB'))
      .mockResolvedValue(undefined);
    renderPage();
    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    fireEvent.change(screen.getByTestId('upload-files-input'), {
      target: { files: [new File(['x'], 'huge.mov'), new File(['x'], 'ok.pdf')] },
    });

    await waitFor(() => expect(mockDataRoomUpload).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByText('huge.mov failed to upload: File exceeds 50MB')).toBeTruthy(),
    );
  });

  // Cancel stops the in-flight file and everything after it, keeps what landed.
  it('cancels a running batch and keeps what already uploaded', async () => {
    mockDataRoomUpload
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(
        (_c: string, _f: File, _p: unknown, _folder: unknown, signal: AbortSignal) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener('abort', () => reject(new Error('Upload aborted'))),
          ),
      );
    renderPage();
    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    fireEvent.change(screen.getByTestId('upload-files-input'), {
      target: {
        files: [new File(['x'], 'one.pdf'), new File(['x'], 'two.pdf'), new File(['x'], 'three.pdf')],
      },
    });

    await waitFor(() => expect(screen.getByText('Uploading 2 of 3: two.pdf')).toBeTruthy());
    fireEvent.click(screen.getByText('Cancel'));

    await waitFor(() =>
      expect(
        screen.getByText(
          'Upload cancelled after 1 of 3 files. Anything already uploaded was kept.',
        ),
      ).toBeTruthy(),
    );
    expect(mockDataRoomUpload).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/failed to upload/)).toBeNull();
  });

  // Google Drive import — editor sees button, clicks it, calls import + refreshes list
  it('calls dataRoomImportFromDrive and re-fetches list when editor clicks "Add from Google Drive"', async () => {
    mockViewerRole = 'editor';
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    const driveButton = screen.getByText('Add from Google Drive');
    expect(driveButton).toBeTruthy();

    fireEvent.click(driveButton);

    await waitFor(() => {
      expect(mockDataRoomImportFromDrive).toHaveBeenCalledWith('case-123', 't', ['a', 'b'], null);
    });

    // dataRoomContents should have been called again after the import
    await waitFor(() => {
      expect(mockDataRoomContents.mock.calls.length).toBeGreaterThan(1);
    });
  });

  // Google Drive import button is NOT visible for viewers
  it('does not show "Add from Google Drive" button for viewer', async () => {
    mockViewerRole = 'viewer';
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    expect(screen.queryByText('Add from Google Drive')).toBeNull();
  });

  // Folders render and clicking a folder navigates into it
  it('renders a folder and navigates into it on click', async () => {
    mockDataRoomContents.mockResolvedValue(contents({ folders: [FAKE_FOLDER] }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Discovery')).toBeTruthy());

    fireEvent.click(screen.getByText('Discovery'));

    await waitFor(() => {
      expect(mockDataRoomContents).toHaveBeenCalledWith('case-123', 'folder-1');
    });
  });

  // Google Drive export — per-file single action saves one file to Drive
  it('exports a single file to Drive via the per-file action', async () => {
    mockPickDriveFolderForExport.mockResolvedValue({ accessToken: 'tok', destinationFolderId: 'folderX' });
    mockDataRoomExportToDrive.mockResolvedValue({
      exported: [{ fileId: 'file-1', name: 'contract.pdf', webViewLink: null }],
      failed: [],
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    fireEvent.click(screen.getAllByTitle('Save to Google Drive')[0]);

    await waitFor(() => expect(mockPickDriveFolderForExport).toHaveBeenCalled());
    await waitFor(() =>
      expect(mockDataRoomExportToDrive).toHaveBeenCalledWith('case-123', 'tok', ['file-1'], 'folderX'),
    );
  });

  // Google Drive export — cancelling the folder picker is a no-op
  it('does nothing when the folder picker is cancelled', async () => {
    mockPickDriveFolderForExport.mockResolvedValue(null);
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    fireEvent.click(screen.getAllByTitle('Save to Google Drive')[0]);

    await waitFor(() => expect(mockPickDriveFolderForExport).toHaveBeenCalled());
    expect(mockDataRoomExportToDrive).not.toHaveBeenCalled();
  });

  // Google Drive export — multi-select bulk action exports all selected files
  it('exports multiple selected files in one call', async () => {
    mockPickDriveFolderForExport.mockResolvedValue({ accessToken: 'tok', destinationFolderId: 'fX' });
    mockDataRoomExportToDrive.mockResolvedValue({ exported: [], failed: [] });
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select contract.pdf' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select evidence.xlsx' }));
    fireEvent.click(screen.getByRole('button', { name: /Save 2 to Google Drive/ }));

    await waitFor(() =>
      expect(mockDataRoomExportToDrive).toHaveBeenCalledWith(
        'case-123',
        'tok',
        expect.arrayContaining(['file-1', 'file-2']),
        'fX',
      ),
    );
  });

  // New folder — prompt for name, create folder, refetch
  it('creates a folder via "New folder" button', async () => {
    mockViewerRole = 'owner';
    const promptSpy = jest.spyOn(window, 'prompt').mockReturnValue('Exhibits');
    renderPage();

    await waitFor(() => expect(screen.getByText('contract.pdf')).toBeTruthy());

    fireEvent.click(screen.getByText('New folder'));

    await waitFor(() => {
      expect(mockDataRoomCreateFolder).toHaveBeenCalledWith('case-123', 'Exhibits', null);
    });

    promptSpy.mockRestore();
  });
});

describe('case file preview', () => {
  beforeEach(() => {
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();
  });

  it('opens an Excel workbook as a viewer, switches sheets and retains the original download', async () => {
    mockViewerRole = 'viewer';
    const bytes = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns:r="rels"><sheets><sheet name="Balances" r:id="r1"/><sheet name="Journal" r:id="r2"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="r1" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8('<sheet><c r="A1" t="s"><v>0</v></c><c r="B3"><v>11.339991400000001</v></c></sheet>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Balance</t></si></sst>'),
      'xl/worksheets/sheet2.xml': strToU8('<sheet><c r="A2" s="1"><v>45292</v></c><c r="C2"><f>2+3</f><v>5</v></c><c r="Z999999"><v>4</v></c></sheet>'),
      'xl/styles.xml': strToU8('<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
    });
    mockDataRoomPreview.mockResolvedValue({ size: bytes.length, arrayBuffer: async () => bytes.buffer });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview evidence.xlsx' }));
    expect(await screen.findByText('11.3399914')).toBeTruthy();
    expect(screen.getByText('Balance')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'B' })).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: '3' })).toBeTruthy();
    expect(mockDataRoomPreview).toHaveBeenCalledWith('case-123', 'file-2', expect.any(Number), expect.any(AbortSignal));
    expect(mockDataRoomDownload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Journal' }));
    expect(screen.getByText('1/1/24')).toBeTruthy();
    expect(screen.getByText('5')).toBeTruthy();
    expect(screen.queryByText('Balance')).toBeNull();
    expect(screen.getByText(/Partial preview/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download original' }));
    expect(mockDataRoomDownload).toHaveBeenCalledWith('case-123', 'file-2', 'evidence.xlsx');
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mockDataRoomPreview.mock.calls[0][3].aborted).toBe(true);
  });

  it('previews PDFs in grid view and releases the object URL on close', async () => {
    mockDataRoomPreview.mockResolvedValue({ size: 20, slice: () => ({ text: async () => '%PDF-' }) });
    renderPage();
    fireEvent.click(await screen.findByTitle('Grid view'));
    fireEvent.click(screen.getByRole('button', { name: 'Preview contract.pdf' }));
    await waitFor(() => expect(document.querySelector('iframe')?.getAttribute('src')).toBe('blob:preview'));
    fireEvent.click(screen.getByLabelText('Close preview'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });

  it('previews raster evidence with zoom controls and revokes the image when closed', async () => {
    mockDataRoomContents.mockResolvedValue(contents({ files: [{ ...FAKE_FILES[0], name: 'photo.png', mimeType: 'image/png' }] }));
    mockDataRoomPreview.mockResolvedValue({ size: 20, slice: () => ({}) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview photo.png' }));
    const image = await screen.findByRole('img', { name: 'photo.png' });
    fireEvent.click(screen.getByLabelText('Zoom in'));
    expect(image.style.width).toBe('150%');
    fireEvent.click(screen.getByLabelText('Close preview'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });

  it('never frames a mislabeled HTML upload and offers a retry', async () => {
    mockDataRoomPreview.mockResolvedValue({ size: 12, slice: () => ({ text: async () => '<html' }) });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview contract.pdf' }));
    expect(await screen.findByText(/Preview unavailable/)).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('does not fetch unsupported or oversized files for preview', async () => {
    const files = [{ ...FAKE_FILES[0], size: '100000000' }, { ...FAKE_FILES[1], name: 'archive.zip', mimeType: 'application/zip' }];
    mockDataRoomContents.mockResolvedValue(contents({ files }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview contract.pdf' }));
    expect(screen.getByText(/limited to 64 MB/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close preview'));
    fireEvent.click(screen.getByRole('button', { name: 'Preview archive.zip' }));
    expect(screen.getByText(/no preview/)).toBeTruthy();
    expect(mockDataRoomPreview).not.toHaveBeenCalled();
  });
});
