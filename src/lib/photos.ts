// One photo per guide of the knowledge base, also used on the homepage. All are free Unsplash photos
// (https://unsplash.com/license; never Unsplash+, which has another licence), credited under each guide.
import type { ImageMetadata } from 'astro';
import type { Lang } from './i18n';
import plant from '../assets/photos/plant.jpg';
import processing from '../assets/photos/processing.jpg';
import roasting from '../assets/photos/roasting.jpg';
import choosing from '../assets/photos/choosing.jpg';
import freshness from '../assets/photos/freshness.jpg';
import brewing from '../assets/photos/brewing.jpg';
import water from '../assets/photos/water.jpg';
import espresso from '../assets/photos/espresso.jpg';
import caffeine from '../assets/photos/caffeine.jpg';

export interface Photo {
  image: ImageMetadata;
  alt: Record<Lang, string>;
  author: string;
  // The photo's page, where its licence is stated.
  source: string;
}

// By the guide's slug.
export const PHOTOS: Record<string, Photo> = {
  plant: {
    image: plant,
    alt: { en: 'A hand picking ripe red coffee cherries from a branch', sk: 'Ruka zbiera z konára zrelé červené kávové čerešne' },
    author: 'Carlos Felipe Ramírez Mesa',
    source: 'https://unsplash.com/photos/Ni7Cfu8AIMI',
  },
  processing: {
    image: processing,
    alt: { en: 'Coffee drying on a long raised wooden bed', sk: 'Káva sa suší na dlhom vyvýšenom drevenom lôžku' },
    author: 'David Maillard',
    source: 'https://unsplash.com/photos/w3in0QT8ePU',
  },
  roasting: {
    image: roasting,
    alt: { en: 'Roasted beans falling from the drum into the cooling tray', sk: 'Upražené zrnká padajú z bubna do chladiacej misy' },
    author: 'Gregory Hayes',
    source: 'https://unsplash.com/photos/Jmc0PORTQ-A',
  },
  choosing: {
    image: choosing,
    alt: { en: 'Hands with two spoons at a row of cups during a coffee tasting', sk: 'Ruky s dvoma lyžicami nad radom šálok pri ochutnávke kávy' },
    author: 'René Porter',
    source: 'https://unsplash.com/photos/7RYrEvbqFM8',
  },
  freshness: {
    image: freshness,
    alt: { en: 'Roasted coffee beans in an open jute sack', sk: 'Pražené kávové zrnká v otvorenom jutovom vreci' },
    author: 'Tina Guina',
    source: 'https://unsplash.com/photos/obV_LM0KjxY',
  },
  brewing: {
    image: brewing,
    alt: { en: 'Water poured from a copper kettle into a white V60', sk: 'Voda z medenej kanvice tečie do bieleho V60' },
    author: 'Julien Labelle',
    source: 'https://unsplash.com/photos/G163WX71GFE',
  },
  water: {
    image: water,
    alt: { en: 'Hot water poured over ground coffee, seen from above', sk: 'Horúca voda tečie na mletú kávu, pohľad zhora' },
    author: 'User_Pascal',
    source: 'https://unsplash.com/photos/3x77VDmUr7g',
  },
  espresso: {
    image: espresso,
    alt: { en: 'Espresso flowing from the bottom of an open portafilter', sk: 'Espresso vyteká zo spodku otvorenej páky' },
    author: 'Scott K',
    source: 'https://unsplash.com/photos/YkS-mhaOjLI',
  },
  caffeine: {
    image: caffeine,
    alt: { en: 'A white cup of black coffee on a saucer', sk: 'Biela šálka čiernej kávy na tanieriku' },
    author: 'Emre',
    source: 'https://unsplash.com/photos/NZMeJsrMC8U',
  },
};
