import { type CollectionEntry, getCollection } from 'astro:content'

// 通用内容按时间排序
function contentSort<T extends { data: { updatedDate?: Date; pubDate: Date } }>(items: T[]): T[] {
  return items.slice().sort((a, b) => {
    const dateA = a.data.updatedDate ?? a.data.pubDate
    const dateB = b.data.updatedDate ?? b.data.pubDate
    return dateB.getTime() - dateA.getTime()
  })
}

export const normalizeTag = (tag: string) => tag.trim().toLowerCase()

export const postsSort = (posts: CollectionEntry<'posts'>[]) => contentSort(posts)
export const notesSort = (notes: CollectionEntry<'notes'>[]) => contentSort(notes)

// 获取所有非草稿文章，按时间排序
export async function getAllPosts(): Promise<CollectionEntry<'posts'>[]> {
  const allPosts = await getCollection('posts')
  return postsSort(allPosts.filter((post) => !post.data.draft))
}

export async function getAllNotes(): Promise<CollectionEntry<'notes'>[]> {
  const allNotes = await getCollection('notes')
  return notesSort(allNotes.filter((note) => !note.data.draft))
}

// 获取所有置顶文章
export async function getPinnedPosts(): Promise<CollectionEntry<'posts'>[]> {
  const allPosts = await getCollection('posts')
  const pinnedPosts = allPosts.filter((post) => post.data.pinned)
  return postsSort(pinnedPosts)
}

// 获取最新的固定数量的文章
export async function getNumPosts(size: number): Promise<CollectionEntry<'posts'>[]> {
  const allPosts = await getCollection('posts')
  return postsSort(allPosts.filter((post) => !post.data.draft)).slice(0, size)
}

// 获取文章与笔记的规范化标签
export async function getAllTags(): Promise<Record<string, number>> {
  const [allPosts, allNotes] = await Promise.all([getAllPosts(), getAllNotes()])
  const postTags = allPosts.flatMap((p) => p.data.tags || [])
  const noteTags = allNotes.flatMap((n) => n.data.tags || [])

  // 构建规范化名称映射：优先使用文章已有的标签大小写
  const canonical = new Map<string, string>()
  for (const tag of postTags) {
    canonical.set(normalizeTag(tag), tag)
  }
  // 笔记独有的标签保留原大小写
  for (const tag of noteTags) {
    const key = normalizeTag(tag)
    if (!canonical.has(key)) {
      canonical.set(key, tag)
    }
  }

  const tags: Record<string, number> = {}
  for (const tag of [...postTags, ...noteTags]) {
    const name = normalizeTag(tag)
    tags[name] = (tags[name] || 0) + 1
  }

  // 同步填充规范化缓存，供 getCanonicalTag 使用
  _canonicalCache = Object.fromEntries(canonical)
  return tags
}

/** 给定一个标签，返回其规范化名称（大小写不敏感匹配）。未注册的标签原样返回。 */
export function getCanonicalTag(tag: string): string {
  return _canonicalCache[normalizeTag(tag)] ?? tag
}

// 模块级缓存，由 getAllTags 填充
let _canonicalCache: Record<string, string> = {}

// 获取project
export async function getAllProjects(): Promise<CollectionEntry<'projects'>[]> {
  const allProjects = await getCollection('projects')
  return allProjects.filter((project) => !project.data.draft)
}
