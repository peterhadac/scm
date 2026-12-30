import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { TextLink } from './TextLink';

export interface Question {
  q: string;
  a: string;
  link: { label: string; href: string };
}

export default function HomeFaq({ questions }: { questions: Question[] }) {
  return (
    <Accordion type="single" collapsible className="border-y">
      {questions.map(({ q, a, link }) => (
        <AccordionItem key={q} value={q}>
          <AccordionTrigger className="text-lg">{q}</AccordionTrigger>
          <AccordionContent className="max-w-[68ch]">
            <p className="m-0">{a}</p>
            <p className="mt-1 mb-0">
              <TextLink href={link.href} className="inline-block py-1 font-medium">
                {link.label}
              </TextLink>
            </p>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
