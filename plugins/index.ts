import type { RehypePlugin, RemarkPlugin } from '@astrojs/markdown-remark'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypeCallouts from 'rehype-callouts'
import rehypeExternalLinks, { type CreateProperties } from 'rehype-external-links'
import rehypeSlug from 'rehype-slug'
import rehypeUnwrapImages from 'rehype-unwrap-images'
import remarkDirective from 'remark-directive'
import remarkDirectiveSugar, { type PropertiesFromTextDirective } from 'remark-directive-sugar'
import remarkImgAttr from 'remark-imgattr'
import remarkSmartypants from 'remark-smartypants'
import { visit } from 'unist-util-visit'
import remarkGithubCard from './remark-github-card'
import remarkLQIP from './remark-lqip.js'
import remarkReadingTime from './remark-reading-time'

export const remarkPlugins = [
  remarkSmartypants,
  remarkDirective,
  [
    remarkDirectiveSugar,
    {
      badge: {
        presets: {
          n: { text: 'NEW' },
        },
      },
      link: {
        // faviconSourceUrl: 'https://icon.horse/icon/{domain}',// 1000/month 国内建议使用
        faviconSourceUrl: 'https://www.google.com/s2/favicons?domain={domain}&sz=128', // recommended ✨
        imgProps: () => {
          const props: ReturnType<PropertiesFromTextDirective> = {
            'aria-hidden': 'true',
          }
          return props
        },
      },
      image: {
        stripParagraph: false,
      },
      video: {
        platforms: {
          // 禁止自动播放，避免干扰
          bilibili: 'https://player.bilibili.com/player.html?bvid={id}&autoplay=0',
        },
      },
    },
  ],
  remarkImgAttr,
  remarkReadingTime,
  remarkLQIP,
  remarkGithubCard,
] as RemarkPlugin[]

export const rehypePlugins = [
  rehypeSlug,
  rehypeUnwrapImages,
  [
    rehypeAutolinkHeadings,
    {
      behavior: 'append',
      properties: (el: Parameters<CreateProperties>[0]) => {
        let text = ''
        visit(el, 'text', (textNode) => {
          text += textNode.value
        })
        return {
          class: 'header-anchor',
          'aria-hidden': 'false',
          'aria-label': text ? `Link to ${text}` : undefined,
        }
      },
      content: (heading: any) => {
        const level = heading.tagName[1]
        return {
          type: 'text',
          value: `h${level}`,
        }
      },
    },
  ],
  [rehypeCallouts, { theme: 'vitepress' }],
  [
    rehypeExternalLinks,
    {
      target: '_blank',
      rel: ['noopener', 'noreferrer'],
    },
  ],
] as RehypePlugin[]
