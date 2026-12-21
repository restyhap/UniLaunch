import type { FolderItem } from '../lib/catalog';
import { AppGlyph } from './AppGlyph';

interface FolderGlyphProps {
  folder: FolderItem;
}

/** Launchpad 风格文件夹：磨砂底板中预览最多 9 个应用图标。 */
export function FolderGlyph({ folder }: FolderGlyphProps) {
  const preview = folder.apps.slice(0, 9);
  return (
    <span className="folder-glyph" data-category={folder.category}>
      <span className="folder-grid" aria-hidden="true">
        {preview.map((app) => (
          <span key={app.id} className="folder-mini">
            <AppGlyph app={app} />
          </span>
        ))}
      </span>
    </span>
  );
}
