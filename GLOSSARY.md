# Slovak Coffee Map

A daily catalogue of the coffees sold by Slovak roasters, built from what each roaster's own website states.

## Language

Each coffee term lists the Slovak wording the site uses. Where Slovak roasters use a borrowed word, so does the site. Words after _Avoid_ are for our own text; roasters' product names stay as they wrote them.

### How we read the shops

**Extraction**:
Reading a coffee's facts from a roaster's page using only extraction rules. AI is never part of it.
_Avoid_: AI extraction, parsing

**Extraction rule**:
A fixed, repeatable instruction for finding one fact on a page. The same page always gives the same result.
_Avoid_: Prompt, heuristic

**Rule improvement**:
The offline work of studying pages that were not properly extracted and writing better extraction rules for them. A person does it, with AI's help.
_Avoid_: AI fallback, re-extraction

**Incomplete coffee**:
A real coffee for which extraction could not find every required fact. It is flagged for rule improvement and not published; the missing fact is never guessed.
_Avoid_: Failed product, broken product

**Tracked roaster**:
A roaster whose shop we read. The others are on the map only; their note says whether the shop doesn't allow price tracking, we haven't tried yet, or the reason isn't recorded. Visitors never read "scrape".
_Slovak_: "obchod nepovoľuje sledovanie cien"; "sledovanie cien sme zatiaľ neskúšali; môže pribudnúť neskôr";
"bez sledovania cien; dôvod nie je zaznamenaný"
As a badge on the homepage: "Prices tracked" or "Not tracked yet".
_Slovak_: "Ceny sledujeme"; "Zatiaľ nesledujeme"
_Avoid_: elsewhere, not tracked; nesledujeme

### The coffee and who sells it

**Roaster**:
A Slovak company that roasts coffee and sells it in its own online shop. The map places it by the town it roasts in.
_Slovak_: pražiareň
_Avoid_: shop, brand, producer; pražiar (the person who roasts), predajca

**Coffee**:
One product a roaster sells to be brewed, such as a single origin or a blend. A coffee sold in two roast types is listed once for each.
_Slovak_: káva
_Avoid_: bean, item; produkt

**Pack**:
One size of a coffee with its own price. A coffee sold in 250 g and 1 kg has two packs.
_Slovak_: balenie; its size is hmotnosť
_Avoid_: tier, variant; gramáž, váha

**Price per 100 g**:
A pack's price divided by its weight, so that packs of any size can be compared.
_Slovak_: cena za 100 g
_Avoid_: unit price; jednotková cena

**Specialty coffee**:
Coffee graded at 80 points or more out of 100 by trained tasters.
_Slovak_: výberová káva; roasters who sell it are "pražiarne výberovej kávy"
_Avoid_: premium or gourmet coffee; výberová pražiareň (says the roastery is select, not the coffee), špeciálna káva

**Whole bean**:
Coffee sold unground.
_Slovak_: zrnková káva

**Ground**:
Coffee the roaster grinds before sending. How finely it is ground is a choice at checkout and says nothing about the roast type.
_Slovak_: mletá káva

**Decaf**:
Coffee with its caffeine removed. It can have any origin, process or roast type.
_Slovak_: bezkofeínová káva; "bez kofeínu" as a short label
_Avoid_: bezof, káva bez

### Where it comes from

**Origin**:
The one country a coffee was grown in, or "Blend" when there are several.
_Slovak_: pôvod; krajina pôvodu in full sentences
_Avoid_: source; pôvod for a region or a farm

**Region**:
The part of a country a coffee was grown in, such as Huila in Colombia.
_Slovak_: región
_Avoid_: origin; oblasť

**Single origin**:
A coffee from one country.
_Slovak_: jednodruhová káva
_Avoid_: jednoodrodová káva (one variety, which is something else)

**Blend**:
A coffee mixed from two or more countries. A mix of two farms in one country is a single origin here, even if the roaster calls it a blend. When the page names no countries, the roaster's word is taken.
_Slovak_: zmes
_Avoid_: mix; blend in our own Slovak text

**Variety**:
The kind of coffee plant, such as Bourbon, Caturra or Gesha.
_Slovak_: odroda
_Avoid_: varietal, species; varieta, druh

**Arabica, Robusta**:
The two species of coffee plant sold. Robusta is stronger in caffeine and more bitter.
_Slovak_: arabika, robusta
_Avoid_: variety; odroda

**Altitude**:
How high above sea level the coffee grew, in metres.
_Slovak_: nadmorská výška, "m n. m."

### Process

**Process**:
How the fruit is removed from the bean and the bean dried after picking. It has a strong effect on taste. The Slovak labels agree with "spracovanie", so they end in -é.
_Slovak_: spracovanie
_Avoid_: preparation; príprava (that is brewing)

**Washed**:
The fruit is washed off before the bean dries. Tastes clean and bright.
_Slovak_: mokré (spracovanie); "premytá káva" in a sentence
_Avoid_: wet process; umytá

**Natural**:
The whole fruit dries around the bean. Tastes fruity and sweet.
_Slovak_: naturálne (spracovanie); "suché spracovanie" means the same
_Avoid_: dry process; prírodná (reads as "organic" or "additive-free")

**Honey**:
The skin is removed and the bean dries with some of its sticky pulp. No honey is involved.
_Slovak_: honey
_Avoid_: pulped natural; medová, medové (reads as honey-flavoured; roasters rarely use it)

**Wet-hulled**:
The bean's inner husk is removed while the bean is still damp. Typical of Indonesia, where it is called giling basah.
_Slovak_: wet-hulled
_Avoid_: semi-washed; mokro lúpaná, polomokré

**Anaerobic**:
The coffee ferments in a sealed tank without oxygen before drying.
_Slovak_: anaeróbne (spracovanie)
_Avoid_: fermented (every process ferments a little); fermentovaná

**Carbonic maceration**:
Whole fruit ferments in a sealed tank filled with carbon dioxide, a method borrowed from wine.
_Slovak_: karbonická macerácia

**Co-ferment**:
Coffee fermented together with something else, such as fruit. The site files it under the main process the roaster names, or "other".
_Slovak_: kofermentácia; kofermentovaná káva
_Avoid_: infused, flavoured; infúzovaná, ochutená

**Barrel aged**:
Green coffee rested in a barrel that held wine or spirits.
_Slovak_: dozrievaná v sude
_Avoid_: calling it a process; sudová káva

### Roast

**Roast type**:
What the coffee is roasted for or packed as: filter, espresso, Nespresso capsule or drip bag.
_Slovak_: praženie as a label; typ praženia in full sentences
_Avoid_: roast level; stupeň praženia

**Roast not stated**:
A coffee whose shop doesn't say what it is roasted for. It is published, but never among coffees for one roast type.
_Slovak_: praženie neuvedené
_Avoid_: unknown roast, any roast; neznáme praženie

**Roast degree**:
How dark the coffee is roasted: light, medium or dark. It is not the roast type: a page that says only "medium" leaves the roast type missing.
_Slovak_: stupeň praženia: svetlé, stredné, tmavé
_Avoid_: roast type, roast level; typ praženia

**Filter roast**:
Coffee roasted for brewing with a paper filter or by steeping, usually lighter.
_Slovak_: káva na filter; "Filter" as a label
_Avoid_: filter káva, prekvapkávaná káva

**Espresso roast**:
Coffee roasted for espresso machines and moka pots, usually darker.
_Slovak_: káva na espresso; "Espresso" as a label
_Avoid_: espresso káva

**Modern espresso, traditional espresso**:
Two styles of espresso roast: lighter and fruitier, or darker and more bitter. Both are the espresso roast type.
_Slovak_: moderné espresso, tradičné espresso

**Omni roast**:
One roast meant for both filter and espresso. The site lists it under both, unless the shop files it only under espresso: there the word says how dark the coffee is.
_Slovak_: omni praženie
_Avoid_: universal roast; univerzálne praženie

**Nespresso capsule**:
A single-serve capsule that fits Nespresso Original machines, made by the roaster and not by Nespresso.
_Slovak_: kapsula pre Nespresso; "Nespresso" as a label
_Avoid_: pod; Nespresso kapsula

**Drip bag**:
A single-serve paper filter filled with ground coffee that hangs on the cup.
_Slovak_: drip bag, plural drip bagy
_Avoid_: brew bag, coffee bag; kávové vrecko

### Taste

**Tasting notes**:
Flavours the roaster says the coffee recalls, such as blackcurrant. They describe the taste; nothing is added.
_Slovak_: chuťový profil
_Avoid_: ingredients, aroma; príchuť (reads as an added flavour)

**Acidity**:
The bright, fruit-like sharpness of a coffee. A quality, not a fault.
_Slovak_: acidita
_Avoid_: sourness; kyslosť (use it only for a badly brewed, sour cup)

**Body**:
How heavy the coffee feels in the mouth.
_Slovak_: telo

**Cupping score**:
The points out of 100 that tasters gave the coffee.
_Slovak_: cuppingové skóre
_Avoid_: rating; hodnotenie (that is a customer review)

### Brewing

**Brew method**:
How a cup is made, such as V60, Aeropress, French press or cold brew. The names stay as they are in Slovak.
_Slovak_: spôsob prípravy
_Avoid_: process; spracovanie, varenie

**Filter coffee**:
The drink made with a filter. The coffee bought for it is a filter roast.
_Slovak_: filtrovaná káva
_Avoid_: filter káva, prekvapkávaná káva

**Cold brew**:
Coffee steeped in cold water for 12 to 24 hours.
_Slovak_: cold brew
_Avoid_: iced coffee; studená káva (also means coffee that went cold), ľadová káva

**Grind size**:
How coarse the ground coffee is, from fine to coarse.
_Slovak_: hrubosť mletia: jemné, stredné, hrubé
_Avoid_: grind setting; hrúbka mletia

**Dose**:
The grams of ground coffee used for one brew.
_Slovak_: dávka

**Brew ratio**:
Grams of coffee to grams of water, written 1:15.
_Slovak_: pomer kávy k vode

**Bloom**:
The first small pour that wets the grounds and lets gas escape.
_Slovak_: bloom; explain as "prvé zaliatie"

**Steep**:
To leave the grounds sitting in water.
_Slovak_: lúhovať
_Avoid_: variť

**Double espresso**:
Two espresso portions in one cup.
_Slovak_: dvojité espresso
_Avoid_: double shot; dvojitý shot
