import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

// The long-form text pages, one MDX file per language: the knowledge base
// guides and about-data. Every other page is a hand-written .astro file; the
// knowledge index also reads the guide descriptions from here.
export const collections = {
  docs: defineCollection({
    loader: glob({ pattern: '**/*.mdx', base: './src/content/docs' }),
    schema: z.object({
      title: z.string(),
      description: z.string(),
      // The day a guide's text last changed, shown under its title.
      updated: z.iso.date().optional(),
    }),
  }),
};
