import { createFileRoute, notFound } from '@tanstack/react-router';

export const Route = createFileRoute('/_demo')({
  beforeLoad: () => {
    if (import.meta.env.MODE !== 'mock') throw notFound();
  },
});
