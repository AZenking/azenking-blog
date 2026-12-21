import { getImage } from 'astro:assets'
import type { CollectionEntry } from 'astro:content'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import type { ImageMetadata } from 'astro'
import sanitizeHtml from 'sanitize-html'
import { SITE } from '~/config'
import { rehypePlugins, remarkPlugins } from '../../plugins'
import { getAllPosts } from '../lib/data'

interface RSSConfig {
  siteUrl: string
  title: string
  description: string
  author: string
  lang: string
  posts: CollectionEntry<'posts'>[]
}

// 站点配置
const SITE_URL = SITE.website.replace(/\/+$/, '')
// 保留原始带尾斜杠的 website，用于生成稳定不透明的订阅标识（RSS GUID、Atom ID）
const OPAQUE_ID_BASE = SITE.website
const config: RSSConfig = {
  siteUrl: SITE_URL,
  title: SITE.title,
  description: SITE.description,
  author: SITE.author,
  lang: SITE.lang,
  posts: await getAllPosts(),
}

const feedUrl = (path: string) => new URL(path, config.siteUrl).href
const postUrl = (postId: string) => feedUrl(`/posts/${postId}/`)

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;')
}

export function stripAnsi(text: string): string {
  return text.replace(new RegExp(`${String.fromCharCode(27)}\\\\[[0-?]*[ -/]*[@-~]`, 'g'), '')
}

export function removeInvalidXmlChars(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: XML 1.0 forbids these control characters.
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
}

function cdata(text: string): string {
  return `<![CDATA[${text.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`
}

const imageModules = import.meta.glob<{ default: ImageMetadata }>('/content/posts/**/*.{jpeg,jpg,png,gif,webp,svg}', {
  eager: true,
})

function cleanHtmlForRSS(htmlContent: string): string {
  let cleaned = htmlContent
  cleaned = cleaned.replace(/<(h[1-6])([^>]*)>(.*?)<a[^>]*href="#[^"]*"[^>]*>[^<]*<\/a><\/\1>/gi, '<$1$2>$3</$1>')
  cleaned = cleaned.replace(/:link\[([^\]]+)\]\{id=([^}]+)\}/g, '<a href="$2">$1</a>')
  cleaned = cleaned.replace(/<img[^>]*src="[^"]*icon\.horse[^"]*"[^>]*>/gi, '')
  cleaned = cleaned.replace(/<a([^>]*)>\s*<img[^>]*>\s*([^<]+)\s*<\/a>/gi, '<a$1>$2</a>')
  cleaned = cleaned.replace(/<figure[^>]*>([\s\S]*?)<\/figure>/gi, (match, content) => {
    const imgMatches = content.match(/<img[^>]*>/g)
    if (imgMatches && imgMatches.length > 1) {
      const selectedImg = imgMatches.find((img: string) => img.includes('img-light')) || imgMatches[0]
      const figcaptionMatch = content.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/)
      return `<figure>${selectedImg}${figcaptionMatch ? figcaptionMatch[0] : ''}</figure>`
    }
    return match
  })
  return cleaned
}

async function processImagePaths(htmlContent: string, postId: string): Promise<string> {
  const imgRegex = /<img([^>]+)src=['"]([^'"]+)['"]([^>]*)>/gi
  let processedContent = htmlContent

  for (const match of Array.from(htmlContent.matchAll(imgRegex))) {
    const [fullMatch, beforeSrc, src, afterSrc] = match
    const normalizedSrc = src.replace(/^\.\//, '')
    if (/^(https?:)?\/\//.test(src) || src.startsWith('/_astro/')) continue
    if (!/^(assets|images)\//.test(normalizedSrc)) continue

    const imagePath = `/content/posts/${postId}/${normalizedSrc}`
    const imageModule = imageModules[imagePath]
    let absoluteUrl: string
    if (imageModule?.default) {
      const optimizedImage = await getImage({ src: imageModule.default })
      absoluteUrl = feedUrl(optimizedImage.src)
    } else {
      console.warn(`Missing feed image: ${imagePath}`)
      absoluteUrl = feedUrl(imagePath)
    }
    processedContent = processedContent.replace(fullMatch, `<img${beforeSrc}src="${absoluteUrl}"${afterSrc}>`)
  }

  return processedContent
}

async function addCoverImage(post: CollectionEntry<'posts'>): Promise<string> {
  if (!post.data.cover) return ''
  const optimizedImage = await getImage({ src: post.data.cover })
  const absoluteUrl = feedUrl(optimizedImage.src)
  return `<img src="${absoluteUrl}" alt="${escapeXml(post.data.title)}" style="width: 100%; height: auto; margin-bottom: 1em;" />`
}

async function processPostsForFeed() {
  const processor = await createMarkdownProcessor({
    remarkPlugins,
    rehypePlugins,
    syntaxHighlight: false,
  })

  return Promise.all(
    config.posts.map(async (post) => {
      if (!post.body) return { ...post, htmlContent: '' }
      const result = await processor.render(post.body)
      const rawHtml = removeInvalidXmlChars(stripAnsi(result.code))
      const sanitizedContent = sanitizeHtml(rawHtml, {
        allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'figure', 'figcaption']),
        allowedAttributes: {
          ...sanitizeHtml.defaults.allowedAttributes,
          a: ['href', 'target', 'rel'],
          img: ['src', 'alt', 'width', 'height', 'class', 'style'],
          figure: ['class'],
          figcaption: ['class'],
        },
      })
      const processedContent = await processImagePaths(cleanHtmlForRSS(sanitizedContent), post.id)
      return { ...post, htmlContent: `${await addCoverImage(post)}\n${processedContent}` }
    }),
  )
}

export async function generateRSS20(): Promise<string> {
  const { title, description, author, lang } = config
  const lastBuildDate = new Date().toUTCString()
  const processedPosts = await processPostsForFeed()

  return `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="/rss/rss-styles.xsl"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeXml(title)}</title>
    <description>${escapeXml(description)}</description>
    <link>${feedUrl('/')}</link>
    <language>${lang}</language>
    <managingEditor>${escapeXml(author)}</managingEditor>
    <webMaster>${escapeXml(author)}</webMaster>
    <pubDate>${lastBuildDate}</pubDate>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <generator>Astro &lt;EY /&gt; Theme</generator>
    <atom:link href="${feedUrl('/rss.xml')}" rel="self" type="application/rss+xml" />
    ${processedPosts
      .map(
        (post) => `
    <item>
      <title>${escapeXml(post.data.title)}</title>
      <link>${postUrl(post.id)}</link>
      <guid isPermaLink="false">${OPAQUE_ID_BASE}/posts/${post.id}</guid>
      <updated>${(post.data.updatedDate || post.data.pubDate).toISOString()}</updated>
      <pubDate>${post.data.pubDate.toUTCString()}</pubDate>
      <description>${cdata(post.data.description || '')}</description>
      <content:encoded>${cdata(post.htmlContent)}</content:encoded>
      <author>${escapeXml(post.data.author || author)}</author>
      ${post.data.tags ? post.data.tags.map((tag) => `<category>${escapeXml(tag)}</category>`).join('') : ''}
    </item>`,
      )
      .join('')}
  </channel>
</rss>`
}

export async function generateAtom10(): Promise<string> {
  const { title, description, author } = config
  const processedPosts = await processPostsForFeed()

  return `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="/rss/atom-styles.xsl"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${config.lang}">
  <title>${escapeXml(title)}</title>
  <subtitle>${escapeXml(description)}</subtitle>
  <link href="${feedUrl('/atom.xml')}" rel="self" type="application/atom+xml"/>
  <link href="${feedUrl('/')}" rel="alternate" type="text/html"/>
  <updated>${new Date().toISOString()}</updated>
  <id>${OPAQUE_ID_BASE}/</id>
  <author>
    <name>${escapeXml(author)}</name>
    <uri>${feedUrl('/')}</uri>
  </author>
  <generator uri="https://github.com/AZenking/magi" version="5.0">Astro &lt;EY /&gt; Theme</generator>
  <rights>Copyright © ${new Date().getFullYear()} ${escapeXml(author)}</rights>
  ${processedPosts
    .map(
      (post) => `
  <entry>
    <title>${escapeXml(post.data.title)}</title>
    <link href="${postUrl(post.id)}" rel="alternate" type="text/html"/>
    <id>${OPAQUE_ID_BASE}/posts/${post.id}</id>
    <updated>${(post.data.updatedDate ?? post.data.pubDate).toISOString()}</updated>
    <published>${post.data.pubDate.toISOString()}</published>
    <author>
      <name>${escapeXml(post.data.author || author)}</name>
    </author>
    <summary type="text">${escapeXml(post.data.description || '')}</summary>
    <content type="html">${cdata(post.htmlContent)}</content>
    ${post.data.tags ? post.data.tags.map((tag) => `<category term="${escapeXml(tag)}" />`).join('\n    ') : ''}
  </entry>`,
    )
    .join('')}
</feed>`
}
