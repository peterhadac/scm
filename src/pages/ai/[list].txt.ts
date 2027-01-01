import type { APIRoute, GetStaticPaths } from 'astro';
import { buildAiList, type AiListKind } from '../../lib/aiLists';
import { flattenProducts } from '../../lib/coffees';

const lists: AiListKind[] = [
  'espresso-fruity',
  'espresso-classic',
  'filter-fruity',
  'filter-classic',
];

export const getStaticPaths: GetStaticPaths = () =>
  lists.map((list) => ({ params: { list } }));

export const GET: APIRoute = ({ params }) => {
  const list = params.list as AiListKind;
  if (!lists.includes(list)) return new Response('Unknown coffee list', { status: 404 });
  return new Response(buildAiList(flattenProducts(), list), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
