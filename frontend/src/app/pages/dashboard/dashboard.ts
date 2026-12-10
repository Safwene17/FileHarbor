import {
  Component,
  ElementRef,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';

import { isPlatformBrowser } from '@angular/common';
import { FileService } from '../../services/file';

type FileFilter =
  | 'all'
  | 'images'
  | 'pdf'
  | 'documents'
  | 'spreadsheets'
  | 'videos'
  | 'audio'
  | 'other';

type SortOrder = 'az' | 'za';

type FileKind =
  | 'pdf'
  | 'image'
  | 'document'
  | 'spreadsheet'
  | 'video'
  | 'audio'
  | 'other';

const THEME_STORAGE_KEY = 'cloudfile-theme';

const FILE_GROUPS: Record<
  Exclude<FileFilter, 'all' | 'other'>,
  readonly string[]
> = {
  images: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'],
  pdf: ['pdf'],
  documents: ['doc', 'docx', 'txt', 'rtf', 'odt'],
  spreadsheets: ['xls', 'xlsx', 'csv', 'ods'],
  videos: ['mp4', 'mov', 'avi', 'mkv', 'webm'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac'],
};

const KNOWN_EXTENSIONS = new Set(
  Object.values(FILE_GROUPS).flat()
);

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard implements OnInit {
  private readonly fileService = inject(FileService);
  private readonly platformId = inject(PLATFORM_ID);

  @ViewChild('fileInput')
  fileInput?: ElementRef<HTMLInputElement>;

  // --------------------------------------------------
  // Theme
  // --------------------------------------------------

  isDarkMode = signal(this.getInitialTheme());

  toggleTheme(): void {
    this.isDarkMode.update((dark) => !dark);

    if (isPlatformBrowser(this.platformId)) {
      try {
        localStorage.setItem(
          THEME_STORAGE_KEY,
          this.isDarkMode() ? 'dark' : 'light'
        );
      } catch {
        // The dashboard still works when storage is unavailable.
      }
    }
  }

  private getInitialTheme(): boolean {
    if (!isPlatformBrowser(this.platformId)) {
      return true;
    }

    try {
      return localStorage.getItem(THEME_STORAGE_KEY) !== 'light';
    } catch {
      return true;
    }
  }

  // --------------------------------------------------
  // Application state
  // --------------------------------------------------

  files = signal<string[]>([]);
  selectedFile = signal<File | null>(null);

  loading = signal(false);
  uploading = signal(false);
  deleting = signal(false);

  downloadingFile = signal<string | null>(null);

  error = signal('');
  success = signal('');

  deletingFile = signal<string | null>(null);
  isDragOver = signal(false);

  // --------------------------------------------------
  // Search, filtering and sorting
  // --------------------------------------------------

  searchQuery = signal('');
  selectedType = signal<FileFilter>('all');
  sortOrder = signal<SortOrder>('az');

  filteredFiles = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const type = this.selectedType();
    const order = this.sortOrder();

    return this.files()
      .filter((filename) => {
        const matchesSearch = filename.toLowerCase().includes(query);

        if (!matchesSearch) {
          return false;
        }

        const extension = this.getFileExtension(filename);

        return this.matchesFileType(extension, type);
      })
      .sort((a, b) => {
        const comparison = a.localeCompare(b, undefined, {
          sensitivity: 'base',
        });

        return order === 'az' ? comparison : -comparison;
      });
  });

  private matchesFileType(
    extension: string,
    filter: FileFilter
  ): boolean {
    if (filter === 'all') {
      return true;
    }

    if (filter === 'other') {
      return !KNOWN_EXTENSIONS.has(extension);
    }

    return FILE_GROUPS[filter].includes(extension);
  }

  clearFilters(): void {
    this.searchQuery.set('');
    this.selectedType.set('all');
    this.sortOrder.set('az');
  }

  // --------------------------------------------------
  // Initialization and file loading
  // --------------------------------------------------

  ngOnInit(): void {
    this.loadFiles();
  }

  loadFiles(): void {
    if (this.loading()) {
      return;
    }

    this.loading.set(true);
    this.error.set('');

    this.fileService.getFiles().subscribe({
      next: (files) => {
        this.files.set(files);
        this.loading.set(false);
      },
      error: (err) => {
        console.error('CloudFile: Unable to retrieve files:', err);

        this.error.set(
          'We could not retrieve your files. Please try again.'
        );

        this.loading.set(false);
      },
    });
  }

  refreshFiles(): void {
    this.success.set('');
    this.loadFiles();
  }

  // --------------------------------------------------
  // File selection and drag-and-drop
  // --------------------------------------------------

  openFilePicker(): void {
    if (!this.uploading()) {
      this.fileInput?.nativeElement.click();
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;

    this.setSelectedFile(input.files?.[0] ?? null);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();

    if (!this.uploading()) {
      this.isDragOver.set(true);
    }
  }

  onDragLeave(event: DragEvent): void {
    const currentTarget = event.currentTarget as HTMLElement;
    const relatedTarget = event.relatedTarget as Node | null;

    // Avoid flickering when moving between children of the drop zone.
    if (relatedTarget && currentTarget.contains(relatedTarget)) {
      return;
    }

    this.isDragOver.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(false);

    if (this.uploading()) {
      return;
    }

    const file = event.dataTransfer?.files?.[0] ?? null;

    this.setSelectedFile(file);
  }

  private setSelectedFile(file: File | null): void {
    this.selectedFile.set(file);
    this.error.set('');
    this.success.set('');
  }

  clearSelectedFile(): void {
    this.selectedFile.set(null);

    if (this.fileInput) {
      this.fileInput.nativeElement.value = '';
    }
  }

  // --------------------------------------------------
  // Upload
  // --------------------------------------------------

  uploadFile(): void {
    const file = this.selectedFile();

    if (!file || this.uploading()) {
      return;
    }

    this.uploading.set(true);
    this.error.set('');
    this.success.set('');

    const filename = file.name;

    this.fileService.uploadFile(file).subscribe({
      next: () => {
        this.clearSelectedFile();

        this.uploading.set(false);
        this.success.set(`${filename} was uploaded successfully.`);

        this.loadFiles();
      },
      error: (err) => {
        console.error('CloudFile: Upload failed:', err);

        this.error.set(
          'Your file could not be uploaded. Please try again.'
        );

        this.uploading.set(false);
      },
    });
  }

  // --------------------------------------------------
  // Download
  // --------------------------------------------------

  downloadFile(filename: string): void {
    if (this.downloadingFile()) {
      return;
    }

    this.error.set('');
    this.success.set('');

    this.downloadingFile.set(filename);

    this.fileService.downloadFile(filename).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');

        link.href = url;
        link.download = filename;

        document.body.appendChild(link);
        link.click();
        link.remove();

        window.setTimeout(() => {
          window.URL.revokeObjectURL(url);
        }, 1000);

        this.downloadingFile.set(null);
      },
      error: (err) => {
        console.error('CloudFile: Download failed:', err);

        this.error.set(
          'Your file could not be downloaded. Please try again.'
        );

        this.downloadingFile.set(null);
      },
    });
  }

  // --------------------------------------------------
  // Delete
  // --------------------------------------------------

  requestDelete(filename: string): void {
    this.deletingFile.set(filename);
    this.error.set('');
    this.success.set('');
  }

  cancelDelete(): void {
    if (this.deleting()) {
      return;
    }

    this.deletingFile.set(null);
  }

  confirmDelete(): void {
    const filename = this.deletingFile();

    if (!filename || this.deleting()) {
      return;
    }

    this.deleting.set(true);
    this.error.set('');
    this.success.set('');

    this.fileService.deleteFile(filename).subscribe({
      next: () => {
        this.deleting.set(false);
        this.deletingFile.set(null);

        this.success.set(`${filename} was deleted successfully.`);

        this.loadFiles();
      },
      error: (err) => {
        console.error('CloudFile: Delete failed:', err);

        this.error.set(
          'Your file could not be deleted. Please try again.'
        );

        this.deleting.set(false);
        this.deletingFile.set(null);
      },
    });
  }

  // --------------------------------------------------
  // File information and display helpers
  // --------------------------------------------------

  getFileExtension(filename: string): string {
    const lastDot = filename.lastIndexOf('.');

    if (lastDot <= 0 || lastDot === filename.length - 1) {
      return '';
    }

    return filename.substring(lastDot + 1).toLowerCase();
  }

  getFileKind(filename: string): FileKind {
    const extension = this.getFileExtension(filename);

    if (extension === 'pdf') return 'pdf';
    if (FILE_GROUPS.images.includes(extension)) return 'image';
    if (FILE_GROUPS.documents.includes(extension)) return 'document';
    if (FILE_GROUPS.spreadsheets.includes(extension)) {
      return 'spreadsheet';
    }
    if (FILE_GROUPS.videos.includes(extension)) return 'video';
    if (FILE_GROUPS.audio.includes(extension)) return 'audio';

    return 'other';
  }

  getFileTypeLabel(filename: string): string {
    const labels: Record<FileKind, string> = {
      pdf: 'PDF document',
      image: 'Image',
      document: 'Document',
      spreadsheet: 'Spreadsheet',
      video: 'Video',
      audio: 'Audio',
      other: 'Other file',
    };

    return labels[this.getFileKind(filename)];
  }

  formatBytes(bytes: number): string {
    if (bytes === 0) {
      return '0 B';
    }

    const units = ['B', 'KB', 'MB', 'GB', 'TB'];

    const index = Math.min(
      Math.floor(Math.log(bytes) / Math.log(1024)),
      units.length - 1
    );

    const value = bytes / Math.pow(1024, index);

    return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }
}