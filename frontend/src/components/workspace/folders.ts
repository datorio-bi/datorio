import type { FolderDto } from '@/api/workspace'

export interface FlatFolder extends FolderDto {
  depth: number
  /** Names from the top folder down to this one */
  path: string
}

/** The folder tree as a list, every folder right after its parent */
export function flattenFolders(tree: FolderDto[]): FlatFolder[] {
  const out: FlatFolder[] = []
  const walk = (folder: FolderDto, depth: number, parentPath: string) => {
    const path = parentPath ? `${parentPath} / ${folder.name}` : folder.name
    out.push({ ...folder, depth, path })
    for (const child of folder.children ?? []) walk(child, depth + 1, path)
  }
  tree.forEach(folder => walk(folder, 0, ''))
  return out
}

/** The folder with everything inside it */
export function folderIdsWithin(folder: FolderDto): Set<number> {
  return new Set(flattenFolders([folder]).map(f => f.id))
}
