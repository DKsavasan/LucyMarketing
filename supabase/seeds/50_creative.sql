-- Copy frameworks, playbooks and banned phrases. Every block is safe to run again.

-- Frameworks: proven ad structures. A concept picks one and fills its slots from the facts bank and the buyer brief.
insert into public.frameworks (key, name, description, when_to_use, slots, hook_types, best_goals, best_platforms, example)
select r.key, r.name, r.description, r.when_to_use, r.slots,
  array(select jsonb_array_elements_text(r.hook_types)), array(select jsonb_array_elements_text(r.best_goals)), array(select jsonb_array_elements_text(r.best_platforms)), r.example
from jsonb_to_recordset($frameworks$[
  {
    "key": "problem_agitate_solve", "name": "The problem, then the fix",
    "description": "Name one problem the buyer already feels, show what it costs them on an ordinary day, then show the product ending it.",
    "when_to_use": "The buyer knows the problem but has got used to it. Needs a pain from the brief that is small and recognisable, not a disaster.",
    "slots": [
      {"key": "problem", "ask": "One pain in the buyer's own words, as a moment rather than a category", "source": "phrase", "required": true},
      {"key": "cost", "ask": "What that problem costs them this week: time, money, mess or embarrassment", "source": "phrase", "required": true},
      {"key": "fix", "ask": "The product by name and the one thing it does about it", "source": "product", "required": true},
      {"key": "proof", "ask": "One fact that makes the fix believable", "source": "fact", "required": true}
    ],
    "hook_types": ["question", "story", "statement"], "best_goals": ["sales", "leads", "app_installs"], "best_platforms": ["meta", "tiktok", "snapchat"],
    "example": "Laundry smells fine, then you put it on and it doesn't. Damp drum, wrong cycle, washed again on Sunday night. One tablet in an empty drum at 60 degrees clears it. Box of 12 is 9.50, enough for a year."
  },
  {
    "key": "before_after_bridge", "name": "Life before and after",
    "description": "Show the buyer's day before, the same day after, and the one thing that connects the two.",
    "when_to_use": "The change is visible in a place, a task or a routine. Never use it for bodies, skin, weight or health.",
    "slots": [
      {"key": "before", "ask": "The situation as it is now, with one detail the buyer would recognise", "source": "phrase", "required": true},
      {"key": "after", "ask": "The same moment once the product is in use, no bigger than the facts allow", "source": "fact", "required": true},
      {"key": "bridge", "ask": "What the buyer actually does to get from one to the other", "source": "product", "required": true},
      {"key": "effort", "ask": "How long or how much work the switch takes", "source": "number", "required": false}
    ],
    "hook_types": ["contrast", "story"], "best_goals": ["sales", "leads"], "best_platforms": ["meta", "tiktok", "reddit"],
    "example": "Monday 8:40: three people asking who has the van keys. The Monday after: nobody asks, because the key cabinet texts whoever took them. Fitted in an hour, with two screws."
  },
  {
    "key": "specific_number", "name": "One specific number",
    "description": "Lead with a single number from the facts that is odd, exact or surprising, then explain what it means for the buyer.",
    "when_to_use": "The facts bank holds a real number that a rival could not copy. An exact number beats a round one.",
    "slots": [
      {"key": "number", "ask": "The number, exactly as it appears in the facts", "source": "number", "required": true},
      {"key": "meaning", "ask": "What that number changes for this buyer", "source": "product", "required": true},
      {"key": "reason", "ask": "Why the number is what it is: material, method or policy", "source": "fact", "required": false},
      {"key": "next_step", "ask": "The offer or the smallest next step", "source": "product", "required": true}
    ],
    "hook_types": ["number", "statement"], "best_goals": ["sales", "traffic", "awareness"], "best_platforms": ["x", "meta", "reddit"],
    "example": "4,212 kilometres. That is how far our test pair went before the sole wore through. Most people walk that in three years. 129 for the pair, resoled for 35."
  },
  {
    "key": "objection_first", "name": "Answer the doubt first",
    "description": "Open with the doubt the buyer has right now, agree that it is fair, then answer it with a fact.",
    "when_to_use": "One objection keeps coming up in reviews, search or the audience test. Strong for people who have seen the product before.",
    "slots": [
      {"key": "objection", "ask": "The main doubt, close to the buyer's own words", "source": "objection", "required": true},
      {"key": "concession", "ask": "What is true about that doubt", "source": "objection", "required": false},
      {"key": "answer", "ask": "The fact that settles it", "source": "fact", "required": true},
      {"key": "safety", "ask": "The guarantee, trial or return policy that lowers the risk", "source": "fact", "required": false}
    ],
    "hook_types": ["question", "statement", "contrast"], "best_goals": ["sales", "leads", "app_installs"], "best_platforms": ["meta", "reddit", "x"],
    "example": "\"A 900 mattress I can't lie on first?\" Fair. So you get it for 100 nights, and we collect it for free if you want your money back. 1 in 14 people do."
  },
  {
    "key": "customer_quote", "name": "Customer quote first",
    "description": "A real customer's words are the headline. The brand only adds who said it, what they bought and where to get it.",
    "when_to_use": "The facts bank holds a review with a detail in it. Skip quotes that only say great or love it.",
    "slots": [
      {"key": "quote", "ask": "A review line, word for word, with a detail in it", "source": "fact", "required": true},
      {"key": "who", "ask": "First name or role, and the rating when there is one", "source": "fact", "required": true},
      {"key": "what", "ask": "The exact product the quote is about", "source": "product", "required": true},
      {"key": "next_step", "ask": "The offer, price or next step", "source": "product", "required": true}
    ],
    "hook_types": ["testimonial", "story"], "best_goals": ["sales", "leads", "app_installs"], "best_platforms": ["meta", "tiktok", "snapchat"],
    "example": "\"My dad is 81 and set it up before I got my coat off.\" Verified review, 5 out of 5. The one-button radio, 64 with free returns."
  },
  {
    "key": "how_it_works", "name": "How it works",
    "description": "Three plain steps from now to done, so the product stops being abstract.",
    "when_to_use": "The product is new, technical or sounds like effort. Works best when one of the steps is surprisingly small.",
    "slots": [
      {"key": "result", "ask": "What is finished at the end", "source": "product", "required": true},
      {"key": "step_one", "ask": "The first thing the buyer does", "source": "fact", "required": true},
      {"key": "step_two", "ask": "What happens next", "source": "fact", "required": true},
      {"key": "step_three", "ask": "The last step and how long it all took", "source": "fact", "required": true}
    ],
    "hook_types": ["how_to", "statement"], "best_goals": ["leads", "app_installs", "traffic"], "best_platforms": ["meta", "tiktok", "x"],
    "example": "Get your deposit back without the argument. Photograph each room. The app dates and signs the photos. Send your landlord the link on moving day. Ten minutes for a two-bed flat."
  },
  {
    "key": "usual_way", "name": "Us against the usual way",
    "description": "Put the normal way of doing it next to this way, line by line. The rival is a habit, never a named company.",
    "when_to_use": "The buyer already pays for the problem in another form: a spreadsheet, a service call, a drawer of half-used things.",
    "slots": [
      {"key": "usual", "ask": "How people handle this today, described fairly", "source": "phrase", "required": true},
      {"key": "usual_cost", "ask": "What that way costs in time, money or bother, only if the facts or the buyer say so", "source": "number", "required": false},
      {"key": "our_way", "ask": "The same job done with the product", "source": "product", "required": true},
      {"key": "difference", "ask": "The one difference that can be checked", "source": "fact", "required": true}
    ],
    "hook_types": ["contrast", "question", "number"], "best_goals": ["sales", "leads", "traffic"], "best_platforms": ["meta", "reddit", "x"],
    "example": "The usual way: five quotes, five site visits, nothing in writing. This way: send six photos, get one fixed price by Thursday. Painting included, the filling too."
  },
  {
    "key": "founder_note", "name": "A personal note",
    "description": "A short note from the person behind it: what annoyed them, what they made, what they still refuse to do.",
    "when_to_use": "The facts or the about page hold a real founding story. Never invent one. Good when the buyer distrusts companies in this field.",
    "slots": [
      {"key": "who", "ask": "Who is speaking and their role", "source": "fact", "required": true},
      {"key": "annoyance", "ask": "The thing that made them start", "source": "fact", "required": true},
      {"key": "choice", "ask": "One choice they made that costs them something", "source": "fact", "required": true},
      {"key": "invitation", "ask": "What they would like the reader to do or try", "source": "product", "required": true}
    ],
    "hook_types": ["story", "statement"], "best_goals": ["awareness", "sales", "leads"], "best_platforms": ["meta", "reddit", "x"],
    "example": "I ran a nursery for eleven years and threw out a skip of plastic pots every spring. So ours are pressed from wool. They cost us four times as much to make. Plant the whole thing, pot and all."
  },
  {
    "key": "use_case_moment", "name": "The moment you need it",
    "description": "One exact moment when the product earns its place: the time, the place, what has just gone wrong.",
    "when_to_use": "The brief has a clear situation. The best way into a crowded category, because rivals show the product and you show the moment.",
    "slots": [
      {"key": "moment", "ask": "The time, the place and what is going on", "source": "phrase", "required": true},
      {"key": "need", "ask": "What the buyer wants in that minute", "source": "phrase", "required": true},
      {"key": "product_in_use", "ask": "The product doing its job in that moment", "source": "product", "required": true},
      {"key": "detail", "ask": "One spec that matters right then", "source": "fact", "required": true}
    ],
    "hook_types": ["story", "statement", "question"], "best_goals": ["awareness", "sales", "app_installs"], "best_platforms": ["tiktok", "snapchat", "meta"],
    "example": "6:10 am, platform 4, rain coming in sideways. Coffee still hot because the lid locks. 350 ml, fits the side pocket of the bag you already carry."
  },
  {
    "key": "price_anchor", "name": "Price next to something they know",
    "description": "Set the price beside a cost the buyer already accepts, so it can be judged in a second.",
    "when_to_use": "Price is the barrier and the sum is honest. Both numbers must be real. Avoid for luxury, where explaining the price lowers it.",
    "slots": [
      {"key": "price", "ask": "The real price, with the period if it is a subscription", "source": "number", "required": true},
      {"key": "anchor", "ask": "Something this buyer already pays for", "source": "phrase", "required": true},
      {"key": "included", "ask": "What the price covers", "source": "fact", "required": true},
      {"key": "way_out", "ask": "Cancel, return or trial terms", "source": "fact", "required": false}
    ],
    "hook_types": ["number", "offer", "contrast"], "best_goals": ["sales", "app_installs", "leads"], "best_platforms": ["meta", "x", "reddit"],
    "example": "One parking fine: 70. A year of reminders for your road tax, inspection and insurance: 12. Cancel in the app, no phone call."
  },
  {
    "key": "myth_fact", "name": "Myth and fact",
    "description": "State the thing most buyers believe, then the fact that changes how they choose.",
    "when_to_use": "A common belief stops people buying or sends them to the wrong product, and the facts prove otherwise.",
    "slots": [
      {"key": "myth", "ask": "The belief, as buyers say it", "source": "objection", "required": true},
      {"key": "fact", "ask": "What is true, with its source", "source": "fact", "required": true},
      {"key": "so_what", "ask": "What the buyer should do differently", "source": "product", "required": true}
    ],
    "hook_types": ["statement", "contrast", "question"], "best_goals": ["awareness", "traffic", "leads"], "best_platforms": ["tiktok", "reddit", "x"],
    "example": "\"You need a south-facing roof for solar.\" East and west roofs make about 85 percent as much. Type in your postcode to see what yours would make."
  },
  {
    "key": "demo", "name": "Watch it work",
    "description": "The product does its job on camera in one take. The words only say what the eye might miss.",
    "when_to_use": "The result shows within seconds. The strongest shape for short video. Start on the action, not on the product standing still.",
    "slots": [
      {"key": "test", "ask": "The exact thing being shown, ideally a hard case", "source": "product", "required": true},
      {"key": "watch_for", "ask": "The detail the viewer should look at", "source": "fact", "required": true},
      {"key": "result", "ask": "What is true when it ends", "source": "fact", "required": true},
      {"key": "next_step", "ask": "Price or next step", "source": "product", "required": true}
    ],
    "hook_types": ["how_to", "statement", "question"], "best_goals": ["sales", "app_installs", "awareness"], "best_platforms": ["tiktok", "snapchat", "meta"],
    "example": "Red wine, white rug, nobody panics. Pour on the water, lay the cloth, stand on it. Count to twenty. The pack of three is 18."
  },
  {
    "key": "numbered_list", "name": "Short numbered list",
    "description": "A promise with a number in it, then that many useful points. Every point stands on its own.",
    "when_to_use": "There are three to five separate facts that each matter. Natural for carousels, one point per frame.",
    "slots": [
      {"key": "promise", "ask": "What the list helps the buyer do or check", "source": "product", "required": true},
      {"key": "point_one", "ask": "The most surprising point", "source": "fact", "required": true},
      {"key": "point_two", "ask": "The second point", "source": "fact", "required": true},
      {"key": "point_three", "ask": "The third point", "source": "fact", "required": true},
      {"key": "point_four", "ask": "A fourth, only if it is as good as the others", "source": "fact", "required": false}
    ],
    "hook_types": ["number", "how_to"], "best_goals": ["traffic", "leads", "awareness"], "best_platforms": ["meta", "x", "reddit"],
    "example": "Three things to check before you sign for a used van. The sill under the side door. The date on the tyres. Whether the second key exists. We put photos of all three on every listing."
  },
  {
    "key": "offer_stack", "name": "Everything you get",
    "description": "List exactly what arrives or happens for the price, in the order the buyer cares about.",
    "when_to_use": "The offer is good and people do not realise how much is in it. Needs real inclusions, and a real end date if one is mentioned.",
    "slots": [
      {"key": "price", "ask": "The price or the deal", "source": "number", "required": true},
      {"key": "main_item", "ask": "The main thing they get", "source": "product", "required": true},
      {"key": "extras", "ask": "Two or three things also included", "source": "fact", "required": true},
      {"key": "terms", "ask": "Delivery, returns or a real deadline", "source": "fact", "required": false}
    ],
    "hook_types": ["offer", "number"], "best_goals": ["sales", "leads"], "best_platforms": ["meta", "snapchat", "tiktok"],
    "example": "Saturday pottery, 48. Two hours at the wheel, your clay, the glazing, and two finished mugs posted to you three weeks later. Eight places each week."
  },
  {
    "key": "creator_script", "name": "First person, to camera",
    "description": "One person says what they thought, what they did and what happened, the way they would tell a friend.",
    "when_to_use": "Short video. The person admits something slightly unflattering early on. Any result they mention must be in the facts.",
    "slots": [
      {"key": "admission", "ask": "What they used to do or believe, in spoken words", "source": "phrase", "required": true},
      {"key": "turn", "ask": "What made them try the product", "source": "phrase", "required": false},
      {"key": "use", "ask": "Them using it, with one specific detail", "source": "product", "required": true},
      {"key": "fact_said", "ask": "The one fact they would repeat to a friend", "source": "fact", "required": true}
    ],
    "hook_types": ["story", "testimonial", "question"], "best_goals": ["app_installs", "sales", "awareness"], "best_platforms": ["tiktok", "snapchat", "meta"],
    "example": "I've paid for the gym since March and been twice. This is a 12 minute session in my kitchen. No mirror, no jumping, the neighbour downstairs is fine. First two weeks are free."
  },
  {
    "key": "how_its_made", "name": "How it is made",
    "description": "Show the step in the making that most buyers never see, and why it is done the slow way.",
    "when_to_use": "Quality is the reason to pay more and the facts describe a real process, material or place.",
    "slots": [
      {"key": "step", "ask": "One step in the making, in concrete terms", "source": "fact", "required": true},
      {"key": "reason", "ask": "Why it is done that way", "source": "fact", "required": true},
      {"key": "effect", "ask": "What the buyer notices because of it", "source": "product", "required": true},
      {"key": "detail", "ask": "A time, a count or a place", "source": "number", "required": false}
    ],
    "hook_types": ["statement", "how_to", "number"], "best_goals": ["awareness", "sales", "traffic"], "best_platforms": ["meta", "tiktok", "reddit"],
    "example": "The dough rests for 36 hours in a cold room in the basement. That is why the crust crackles when you press it. We bake 140 loaves a day, and the last one goes at about two."
  },
  {
    "key": "who_its_for", "name": "Who it is for, and who it isn't",
    "description": "Say plainly which use this suits and which it does not. Turning some people away makes the rest believe you.",
    "when_to_use": "The product fits a narrow use well. Describe the use or the job, never the reader's body, health, money or beliefs.",
    "slots": [
      {"key": "good_for", "ask": "The use it is built for", "source": "product", "required": true},
      {"key": "not_for", "ask": "A use it does not suit, stated honestly", "source": "fact", "required": true},
      {"key": "why", "ask": "The spec that explains both", "source": "fact", "required": true},
      {"key": "next_step", "ask": "Where to check whether it fits", "source": "product", "required": false}
    ],
    "hook_types": ["statement", "contrast", "question"], "best_goals": ["leads", "traffic", "sales"], "best_platforms": ["reddit", "x", "meta"],
    "example": "Made for teams that invoice fewer than 200 times a month. Past that you need something heavier. Under it, you will close the month in an afternoon, because there are only four screens."
  }
]$frameworks$::jsonb) as r(key text, name text, description text, when_to_use text, slots jsonb, hook_types jsonb, best_goals jsonb, best_platforms jsonb, example text)
on conflict (key) do update set
  version = public.frameworks.version + (case when (public.frameworks.description, public.frameworks.slots) is distinct from (excluded.description, excluded.slots) then 1 else 0 end),
  name = excluded.name, description = excluded.description, when_to_use = excluded.when_to_use, slots = excluded.slots,
  hook_types = excluded.hook_types, best_goals = excluded.best_goals, best_platforms = excluded.best_platforms, example = excluded.example;

-- Playbooks. `match`: every key given must contain the campaign's value. The first nine rows are one per business model
-- (they name all five goals, so they rank above the goal-only rows); the rest add what changes with the goal alone.
-- angles: {key, label, goals it suits, idea, needs}. Angle keys are shared across playbooks so results can be compared.
insert into public.playbooks (key, label, match, angles, formats, proof_to_find, pitfalls, seasonality)
select r.key, r.label, r.match, r.angles, r.formats,
  array(select jsonb_array_elements_text(r.proof_to_find)), array(select jsonb_array_elements_text(r.pitfalls)), r.seasonality
from jsonb_to_recordset($playbooks$[
  {
    "key": "online_shop", "label": "Online shop",
    "match": {"businessModel": ["online_shop"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "moment", "label": "The moment it is needed", "goals": ["awareness", "sales", "traffic"], "idea": "Show the exact time and place where the product earns its keep.", "needs": "A situation from the buyer brief and a product photo"},
      {"key": "proof", "label": "A customer said it", "goals": ["sales", "traffic", "leads"], "idea": "Let one detailed review carry the ad.", "needs": "A review with a detail in it"},
      {"key": "risk", "label": "Easy to send back", "goals": ["sales"], "idea": "Answer the fear of buying the wrong thing online with the return or trial terms.", "needs": "Return, trial or guarantee terms"},
      {"key": "value", "label": "What the price covers", "goals": ["sales", "traffic"], "idea": "Make the price make sense by what is included or how long it lasts.", "needs": "A price and an inclusion or lifespan fact"},
      {"key": "making", "label": "How it is made", "goals": ["awareness", "sales"], "idea": "One step in the making that explains the quality.", "needs": "A fact about material, method or place"},
      {"key": "demo", "label": "Watch it work", "goals": ["awareness", "sales", "app_installs"], "idea": "A hard test on camera, one take.", "needs": "A result that can be seen"},
      {"key": "choosing", "label": "Help them choose", "goals": ["traffic", "leads"], "idea": "Which size, shade or model suits which use.", "needs": "Two or more products with a clear difference"}
    ],
    "formats": {"meta": ["image", "carousel", "video"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["image", "text"], "x": ["image", "video"]},
    "proof_to_find": ["Reviews that mention a detail, with the rating", "Review count and average rating", "Return window and who pays for it", "Delivery time and cost", "Material, size, weight and lifespan", "Best-selling item and how many have been sold"],
    "pitfalls": ["Showing the product on a blank background with a slogan, which any rival could run", "Leading with a discount when the buyer does not know the product yet", "Claiming free delivery or returns without checking the terms", "Using a picture in which the product's shape, label or colour has changed"],
    "seasonality": [{"when": "Late November", "months": [11], "why": "Big sale week. Auction prices rise, so start warming people up two to three weeks earlier."}, {"when": "December, until the last delivery date", "months": [12], "why": "Gifts. The last posting date is a true deadline and works better than a discount."}, {"when": "January", "months": [1], "why": "Auction prices fall and people replace things they were not given."}]
  },
  {
    "key": "software", "label": "Software",
    "match": {"businessModel": ["software"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "usual_way", "label": "Against the spreadsheet", "goals": ["leads", "sales", "traffic"], "idea": "Put the way they do the job today next to the same job in the product.", "needs": "The current habit in buyers' words and one real feature"},
      {"key": "time_back", "label": "The task that disappears", "goals": ["leads", "sales", "app_installs"], "idea": "Name one dull task and show it finished.", "needs": "A feature that removes a step, and a time if one is published"},
      {"key": "screen", "label": "One screen, one job", "goals": ["awareness", "traffic", "app_installs"], "idea": "A real screen doing one thing, large enough to read.", "needs": "A clean screenshot"},
      {"key": "risk", "label": "Try it without a call", "goals": ["leads", "sales"], "idea": "Say what trying it involves: length of trial, card needed or not, how to leave.", "needs": "Trial and cancellation terms"},
      {"key": "proof", "label": "A team like theirs", "goals": ["leads", "sales"], "idea": "A customer by type and size, and what changed.", "needs": "A published customer story with a number or a quote"},
      {"key": "price", "label": "Price in the open", "goals": ["sales", "leads"], "idea": "Publish the price when the rest of the category hides it.", "needs": "A public price and what it covers"},
      {"key": "teaching", "label": "Useful before you buy", "goals": ["traffic", "leads", "awareness"], "idea": "Give away a checklist, a template or one thing worth knowing.", "needs": "A real guide, template or finding"}
    ],
    "formats": {"meta": ["image", "video", "carousel"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["text", "image"], "x": ["image", "text", "video"]},
    "proof_to_find": ["How long setup takes", "Number of teams or companies using it", "Named connections to tools the buyer already has", "Trial length and whether a card is needed", "A customer quote about one task", "Security or compliance certificates, named exactly"],
    "pitfalls": ["Talking about productivity in general when one task would do", "Abstract shapes and glowing dashboards instead of the real screen", "Asking a cold reader to book a demo before they know what it does", "Time or money savings that no customer story supports"],
    "seasonality": [{"when": "January", "months": [1], "why": "New budgets and new tools."}, {"when": "September", "months": [9], "why": "Teams come back and fix what annoyed them before the summer."}, {"when": "The last weeks of a quarter", "months": [3, 6, 9, 12], "why": "Budget that must be used, and buyers with less time to evaluate."}]
  },
  {
    "key": "local_service", "label": "Local service",
    "match": {"businessModel": ["local_service"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "local", "label": "Around the corner", "goals": ["awareness", "leads", "sales", "traffic"], "idea": "Name the area and show the real place, van or person.", "needs": "A service area and a real photo"},
      {"key": "speed", "label": "How soon", "goals": ["leads", "sales"], "idea": "Say when someone can actually come, reply or fit you in.", "needs": "A published response time or opening hours"},
      {"key": "price", "label": "The price before the visit", "goals": ["leads", "sales"], "idea": "A fixed price, a from price or a free quote, with what it covers.", "needs": "A real price or quote policy"},
      {"key": "people", "label": "Who turns up", "goals": ["awareness", "leads"], "idea": "The person who will be at the door, with their name and experience.", "needs": "Team facts and permission to show them"},
      {"key": "proof", "label": "A neighbour's review", "goals": ["leads", "sales"], "idea": "A review that mentions the job, the area or how it was left afterwards.", "needs": "A local review with a detail"},
      {"key": "moment", "label": "When it goes wrong", "goals": ["awareness", "leads"], "idea": "The moment people finally make the call.", "needs": "A situation from the buyer brief"},
      {"key": "how_it_works", "label": "What happens when you book", "goals": ["leads", "traffic"], "idea": "Three steps from message to finished job.", "needs": "The real booking steps"}
    ],
    "formats": {"meta": ["image", "video", "carousel"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["text", "image"], "x": ["image"]},
    "proof_to_find": ["Number of local reviews and the average", "Years in the area", "Licences, insurance and trade memberships, named exactly", "Opening hours and how fast they reply", "Fixed prices or from prices", "Photos of real jobs, staff and the place itself"],
    "pitfalls": ["Stock photos of people who do not work there", "Advertising outside the area they can reach", "Promising same-day when the site does not", "Sending people to a home page with no phone number or booking button"],
    "seasonality": [{"when": "First cold week of the year", "months": [], "why": "Heating, roofs and cars fail at once, and people call the first name they remember."}, {"when": "The month before big holidays", "months": [], "why": "People want homes, hair and cars ready for a date, so the deadline is real."}, {"when": "Early spring", "months": [], "why": "Outdoor and home work is planned now and done later."}]
  },
  {
    "key": "app", "label": "Mobile app",
    "match": {"businessModel": ["app"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "in_use", "label": "The app in someone's hand", "goals": ["app_installs", "awareness"], "idea": "Show the real screen being used in the place it is used.", "needs": "Real screens or a screen recording"},
      {"key": "first_minute", "label": "The first minute", "goals": ["app_installs", "traffic"], "idea": "What you have done sixty seconds after opening it.", "needs": "The real first-use steps"},
      {"key": "moment", "label": "The moment you open it", "goals": ["awareness", "app_installs"], "idea": "The queue, the bus, the kitchen: the exact time it helps.", "needs": "A situation from the buyer brief"},
      {"key": "price", "label": "Free means what", "goals": ["app_installs", "sales"], "idea": "Say what is free, what is paid and what it costs.", "needs": "Free tier and price facts"},
      {"key": "proof", "label": "A store review", "goals": ["app_installs", "sales"], "idea": "A review with a detail, plus the rating and how many gave it.", "needs": "Store rating, count and a quote"},
      {"key": "usual_way", "label": "Against the old habit", "goals": ["app_installs", "awareness"], "idea": "The notebook, the group chat, the guessing, next to the app.", "needs": "The current habit in buyers' words"}
    ],
    "formats": {"meta": ["video", "image"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["image", "text"], "x": ["video", "image"]},
    "proof_to_find": ["Store rating and number of ratings", "What is free and what is paid", "Which phones it works on", "Number of people using it", "A review that names one feature"],
    "pitfalls": ["Showing a screen the app does not have", "Hiding that there is a subscription", "A video that explains for ten seconds before the app appears", "Phones floating in space with unreadable screens"],
    "seasonality": [{"when": "Late December to mid January", "months": [12, 1], "why": "New phones and new routines. Install costs often drop after the holidays."}, {"when": "Back to school", "months": [8, 9], "why": "Routines restart for students and parents."}]
  },
  {
    "key": "lead_generation", "label": "Lead generation",
    "match": {"businessModel": ["lead_generation"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "small_step", "label": "The smallest first step", "goals": ["leads", "traffic"], "idea": "Say exactly what they fill in, how long it takes and what comes back.", "needs": "The real form length and reply time"},
      {"key": "answer", "label": "One question answered", "goals": ["leads", "traffic", "awareness"], "idea": "Answer a question buyers type into search, and offer the rest.", "needs": "A real guide, calculator or finding"},
      {"key": "risk", "label": "What happens after you send it", "goals": ["leads"], "idea": "Who calls, when, and what they will not do.", "needs": "A published contact or privacy promise"},
      {"key": "proof", "label": "Someone in the same spot", "goals": ["leads", "sales"], "idea": "A case by situation and outcome, with nothing promised for the reader.", "needs": "A published case or quote"},
      {"key": "cost", "label": "What it costs to ask", "goals": ["leads", "sales"], "idea": "Free first call, fixed fee or a price range, stated plainly.", "needs": "Fee facts"},
      {"key": "expertise", "label": "The person who answers", "goals": ["awareness", "leads"], "idea": "A named expert and one thing they know that most people get wrong.", "needs": "Team credentials"}
    ],
    "formats": {"meta": ["image", "video", "carousel"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["text", "image"], "x": ["text", "image"]},
    "proof_to_find": ["How long the form or first call takes", "How quickly someone replies", "Qualifications, licences and registrations, named exactly", "Number of cases or clients served", "What the first step costs"],
    "pitfalls": ["Calling out the reader's debt, health, age or family situation", "Promising an outcome for a case nobody has looked at", "A form that asks for more than the ad said", "Counting cheap leads that never answer the phone as a win"],
    "seasonality": [{"when": "January", "months": [1], "why": "People act on money, health and career decisions they put off."}, {"when": "The weeks before official deadlines", "months": [], "why": "Tax, enrolment and renewal dates are true deadlines. Use the real date."}]
  },
  {
    "key": "marketplace", "label": "Marketplace",
    "match": {"businessModel": ["marketplace"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "one_find", "label": "One good find", "goals": ["sales", "traffic", "awareness"], "idea": "One real listing with its price and place, instead of talking about choice.", "needs": "A live listing the brand may show"},
      {"key": "trust", "label": "What if it goes wrong", "goals": ["sales", "leads"], "idea": "How payment, checks and refunds work between strangers.", "needs": "Buyer and seller protection terms"},
      {"key": "seller_side", "label": "What sellers earn", "goals": ["leads", "app_installs"], "idea": "A real fee, a real payout time and how listing works.", "needs": "Fee and payout facts"},
      {"key": "nearby", "label": "Close to you", "goals": ["awareness", "app_installs", "traffic"], "idea": "What is on offer in one named area.", "needs": "Counts or listings by place"},
      {"key": "how_it_works", "label": "From search to done", "goals": ["leads", "app_installs"], "idea": "Three steps, with the awkward part handled.", "needs": "The real steps"},
      {"key": "value", "label": "Next to buying new", "goals": ["sales", "traffic"], "idea": "A fair price comparison with the usual way to get the same thing.", "needs": "Two prices that can both be checked"}
    ],
    "formats": {"meta": ["carousel", "image", "video"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["image", "text"], "x": ["image"]},
    "proof_to_find": ["Number of live listings or sellers", "Fees for each side", "Payment protection and refund terms", "How people are checked", "Typical time to sell, book or receive"],
    "pitfalls": ["Talking to buyers and sellers in the same ad", "Showing a listing that is gone", "Saying thousands of choices when one good one would do", "Promising earnings"],
    "seasonality": [{"when": "January and September", "months": [1, 9], "why": "People clear out, move and start over, so supply and demand both rise."}, {"when": "Before long holidays", "months": [], "why": "Bookings and gifts rise and good listings go early."}]
  },
  {
    "key": "media", "label": "Media and creators",
    "match": {"businessModel": ["media"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "best_piece", "label": "The best thing in it", "goals": ["traffic", "awareness", "leads"], "idea": "Quote the strongest line, finding or scene and stop there.", "needs": "A real piece of content with a date"},
      {"key": "habit", "label": "When people read it", "goals": ["leads", "app_installs", "sales"], "idea": "Where it fits in a day and how long it takes.", "needs": "Length and publishing rhythm"},
      {"key": "point_of_view", "label": "What it stands for", "goals": ["awareness", "sales"], "idea": "One thing this publication does that others in its field do not.", "needs": "An editorial promise on the site"},
      {"key": "price", "label": "What a subscription buys", "goals": ["sales", "leads"], "idea": "Price per month beside what actually arrives.", "needs": "Price and contents"},
      {"key": "proof", "label": "A reader's words", "goals": ["sales", "leads"], "idea": "A reader quote with a detail about use, plus the number of readers.", "needs": "A reader quote or a published count"}
    ],
    "formats": {"meta": ["image", "video", "carousel"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["text", "image"], "x": ["text", "image", "video"]},
    "proof_to_find": ["Number of readers, listeners or subscribers", "How often it comes out and how long it is", "One quotable finding with its date", "Price and how to cancel", "Awards, named exactly"],
    "pitfalls": ["A teaser that hides the subject so people feel tricked after the tap", "Promising a story the page does not contain", "Selling the subscription before showing any of the work"],
    "seasonality": [{"when": "New year", "months": [1], "why": "New reading and listening habits start."}, {"when": "Around known events in the field", "months": [], "why": "Interest peaks on dates that can be planned for."}]
  },
  {
    "key": "nonprofit", "label": "Nonprofit",
    "match": {"businessModel": ["nonprofit"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "one_story", "label": "One person, one day", "goals": ["awareness", "sales", "leads"], "idea": "One consented story with their words, told with respect and without pity.", "needs": "A published story with permission"},
      {"key": "gift_buys", "label": "What a gift does", "goals": ["sales", "leads"], "idea": "One amount and the exact thing it pays for.", "needs": "A published cost per outcome"},
      {"key": "progress", "label": "How far along", "goals": ["sales", "awareness"], "idea": "A real target, the amount raised and what is left.", "needs": "Current fundraising figures"},
      {"key": "openness", "label": "Where the money goes", "goals": ["sales", "leads"], "idea": "The share spent on the work, with the report to check it.", "needs": "An annual report figure"},
      {"key": "join_in", "label": "An hour of your time", "goals": ["leads", "traffic"], "idea": "What volunteers do on a real shift, when and where.", "needs": "Volunteer roles and dates"}
    ],
    "formats": {"meta": ["video", "image", "carousel"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["text", "image"], "x": ["image", "video", "text"]},
    "proof_to_find": ["Cost per meal, night, tree, lesson or other unit", "Share of income spent on the work and its source", "Registration number", "Number of people or places helped last year", "Stories with consent to publish"],
    "pitfalls": ["Guilt, shock images or pity", "Showing people who have not agreed to be shown", "Invented urgency around a matched gift", "Counting likes as support"],
    "seasonality": [{"when": "The last weeks of the year", "months": [11, 12], "why": "Giving peaks, and tax years end in many countries."}, {"when": "The charity's own awareness day", "months": [], "why": "The press talks about the subject, so the ad has company."}]
  },
  {
    "key": "other", "label": "Any other business",
    "match": {"businessModel": ["other"], "goals": ["awareness", "traffic", "sales", "leads", "app_installs"]},
    "angles": [
      {"key": "moment", "label": "The moment it is needed", "goals": ["awareness", "sales", "leads"], "idea": "The exact time and place the buyer wants this.", "needs": "A situation from the buyer brief"},
      {"key": "proof", "label": "Someone who used it", "goals": ["sales", "leads"], "idea": "A customer's words with a detail in them.", "needs": "A quote or review"},
      {"key": "how_it_works", "label": "What happens first", "goals": ["leads", "traffic"], "idea": "The first three steps, so it stops feeling like effort.", "needs": "The real steps"},
      {"key": "risk", "label": "The main doubt", "goals": ["sales", "leads", "app_installs"], "idea": "Say the biggest objection out loud and answer it with a fact.", "needs": "An objection and the fact that settles it"},
      {"key": "price", "label": "The price in plain sight", "goals": ["sales", "leads"], "idea": "The price and what it covers.", "needs": "A price"}
    ],
    "formats": {"meta": ["image", "video", "carousel"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["text", "image"], "x": ["image", "text"]},
    "proof_to_find": ["Prices and what they include", "Reviews with a detail", "Numbers the business publishes about itself", "Guarantees and terms", "Names of certificates or awards"],
    "pitfalls": ["Describing the category instead of this business", "Claims with nothing behind them", "Two messages in one ad"],
    "seasonality": []
  },
  {
    "key": "goal_awareness", "label": "Goal: get noticed",
    "match": {"goals": ["awareness"]},
    "angles": [
      {"key": "moment", "label": "A scene they know", "goals": ["awareness"], "idea": "Start in the middle of a moment this audience lives every week. The brand is part of the scene.", "needs": "A situation from the buyer brief"},
      {"key": "making", "label": "Something they did not know", "goals": ["awareness"], "idea": "One true, odd detail about how the thing is made or used.", "needs": "An unusual fact"},
      {"key": "point_of_view", "label": "What the brand refuses to do", "goals": ["awareness"], "idea": "A choice the brand made that costs it something.", "needs": "A stated policy or founding story"}
    ],
    "formats": {"meta": ["video", "image"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["image"], "x": ["video", "image"]},
    "proof_to_find": ["A founding story", "A detail about the making", "A number only this brand has"],
    "pitfalls": ["Pushing a discount at people who have never heard of the brand", "Showing the name only at the end", "A pretty picture that could belong to any brand in the category"],
    "seasonality": []
  },
  {
    "key": "goal_traffic", "label": "Goal: send visits",
    "match": {"goals": ["traffic"]},
    "angles": [
      {"key": "teaching", "label": "One useful thing, then the rest", "goals": ["traffic"], "idea": "Give one complete, useful point in the ad. The page holds the others.", "needs": "A page with real content"},
      {"key": "choosing", "label": "Which one is right", "goals": ["traffic"], "idea": "A question that the page answers in under a minute.", "needs": "A guide, quiz or comparison page"},
      {"key": "one_find", "label": "One thing worth a look", "goals": ["traffic"], "idea": "One item, its price and the reason it stands out.", "needs": "A product with a distinct fact"}
    ],
    "formats": {"meta": ["image", "carousel"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["text", "image"], "x": ["image", "text"]},
    "proof_to_find": ["What is on the page that is not elsewhere", "Reading or completion time", "One finding or price worth quoting"],
    "pitfalls": ["Hiding the subject to force a tap", "Promising something the page does not show first", "More than one benefit"],
    "seasonality": []
  },
  {
    "key": "goal_sales", "label": "Goal: make sales",
    "match": {"goals": ["sales"]},
    "angles": [
      {"key": "offer", "label": "The offer, complete", "goals": ["sales"], "idea": "What they get, what it costs, when it arrives.", "needs": "Price, inclusions and delivery"},
      {"key": "proof", "label": "Proof, then price", "goals": ["sales"], "idea": "A detailed review or number first, the price right after.", "needs": "A review or number and a price"},
      {"key": "risk", "label": "The last doubt", "goals": ["sales"], "idea": "Answer the one thing that stops people at the basket.", "needs": "An objection and the term or fact that settles it"}
    ],
    "formats": {"meta": ["image", "carousel", "video"], "tiktok": ["video"], "snapchat": ["video", "image"], "reddit": ["image", "text"], "x": ["image", "video"]},
    "proof_to_find": ["Current price and any real end date", "Return terms", "The most common reason people hesitate", "Stock or capacity limits that are true"],
    "pitfalls": ["Countdowns and low-stock lines that are not real", "The offer buried at the end of the text", "A price in the ad that differs from the page"],
    "seasonality": []
  },
  {
    "key": "goal_leads", "label": "Goal: collect leads",
    "match": {"goals": ["leads"]},
    "angles": [
      {"key": "small_step", "label": "Little effort, clear return", "goals": ["leads"], "idea": "What they give, what they get back and when.", "needs": "Form length, reply time and what is sent"},
      {"key": "answer", "label": "The thing they were searching for", "goals": ["leads"], "idea": "A price, checklist or answer that people usually have to ask for.", "needs": "A real resource"},
      {"key": "expertise", "label": "Who will answer", "goals": ["leads"], "idea": "The named person on the other side and why they know the subject.", "needs": "Team facts"}
    ],
    "formats": {"meta": ["image", "video"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["text", "image"], "x": ["text", "image"]},
    "proof_to_find": ["Time to complete", "What happens next and when", "Privacy or no-spam promise on the site"],
    "pitfalls": ["Asking for a meeting as the first step", "Saying free without saying what", "Wording that points at the reader's private situation"],
    "seasonality": []
  },
  {
    "key": "goal_app_installs", "label": "Goal: get installs",
    "match": {"goals": ["app_installs"]},
    "angles": [
      {"key": "in_use", "label": "Thumb on the screen", "goals": ["app_installs"], "idea": "The app being used within the first second, at readable size.", "needs": "Real screens"},
      {"key": "first_minute", "label": "Done in a minute", "goals": ["app_installs"], "idea": "The first useful result after opening.", "needs": "The real first steps"},
      {"key": "price", "label": "What is free", "goals": ["app_installs"], "idea": "Free tier, trial and price, stated before the store does.", "needs": "Price facts"}
    ],
    "formats": {"meta": ["video", "image"], "tiktok": ["video"], "snapchat": ["video"], "reddit": ["image"], "x": ["video"]},
    "proof_to_find": ["Store rating and count", "Free and paid features", "Supported phones"],
    "pitfalls": ["Explaining the idea before showing the app", "Screens that do not exist", "Leaving out the subscription"],
    "seasonality": []
  },
  {
    "key": "stage_returning", "label": "People who have visited before",
    "match": {"stage": ["retargeting"]},
    "angles": [
      {"key": "risk", "label": "The doubt that stopped them", "goals": ["sales", "leads", "app_installs"], "idea": "Answer the most common objection with a fact. Do not mention that they visited.", "needs": "An objection and its answer"},
      {"key": "proof", "label": "What others said after buying", "goals": ["sales", "leads"], "idea": "A review about the part people worry about.", "needs": "A review that covers the objection"},
      {"key": "offer", "label": "The terms again, shorter", "goals": ["sales", "leads"], "idea": "Price, delivery, returns in three short lines.", "needs": "Current terms"}
    ],
    "formats": {"meta": ["carousel", "image"], "tiktok": ["video"], "snapchat": ["image", "video"], "reddit": ["image"], "x": ["image"]},
    "proof_to_find": ["Top objection by count", "Guarantee and return terms", "Reviews that answer the objection"],
    "pitfalls": ["Telling people you saw them on the site", "Repeating the first ad", "Giving a discount to people who were about to pay full price"],
    "seasonality": []
  }
]$playbooks$::jsonb) as r(key text, label text, match jsonb, angles jsonb, formats jsonb, proof_to_find jsonb, pitfalls jsonb, seasonality jsonb)
on conflict (key) do update set
  label = excluded.label, match = excluded.match, angles = excluded.angles, formats = excluded.formats,
  proof_to_find = excluded.proof_to_find, pitfalls = excluded.pitfalls, seasonality = excluded.seasonality;

-- Banned phrases, global list (workspace_id is null). Workspaces add their own rows.
-- phrase: matched as whole words, any case, curly or straight apostrophes.
-- pattern: a JavaScript regular expression run with the flags "iu" on one piece of text at a time.
-- scope generic: the draft fails. scope policy: a person or the critic must check it against the facts. scope visual: named to the image model and the critic as things to avoid.
insert into public.banned_phrases (workspace_id, phrase, kind, scope, reason)
select null, item, g.kind, g.scope, g.reason
from jsonb_to_recordset($banned$[
  {"scope": "generic", "kind": "phrase", "reason": "A machine's favourite opener. It says nothing about this business.", "items": [
    "in today's world", "in today's fast-paced world", "fast-paced world", "in today's digital age", "in the digital age", "in a world where", "imagine a world", "picture this", "ever-evolving", "ever-changing landscape", "now more than ever", "at the end of the day", "when it comes to", "let's face it", "let's be honest", "let's be real", "we get it", "we've all been there", "here's the thing", "here's the kicker", "here's the deal", "here's why", "but here's the catch", "think again", "it's no secret that", "it's time to", "little did"
  ]},
  {"scope": "generic", "kind": "phrase", "reason": "A superlative anyone can claim. Replace it with the fact that would make a reader think it.", "items": [
    "game changer", "game-changer", "game-changing", "groundbreaking", "cutting-edge", "cutting edge", "state-of-the-art", "state of the art", "best-in-class", "best in class", "world-class", "industry-leading", "second to none", "unparalleled", "unmatched", "unrivaled", "unrivalled", "unbeatable", "one of a kind", "next-level", "next level", "next-gen", "next-generation", "top-notch", "premium quality", "high-quality", "finest quality", "superior quality", "unforgettable", "like never before", "stunning", "breathtaking", "the ultimate", "holy grail", "must-have", "a testament to", "innovative solutions", "tailored solutions", "customized solutions"
  ]},
  {"scope": "generic", "kind": "phrase", "reason": "Empty comfort. Say what is easier, and by how much.", "items": [
    "hassle-free", "hassle free", "stress-free", "worry-free", "peace of mind", "effortless", "effortlessly", "with ease", "at your fingertips", "all in one place", "one-stop shop", "one-stop solution", "got you covered", "have you covered", "sit back and relax", "it's that simple", "it's that easy", "as easy as 1-2-3", "simple yet powerful", "no strings attached", "the best of both worlds", "so you can focus on what matters", "focus on what matters most", "what matters most"
  ]},
  {"scope": "generic", "kind": "phrase", "reason": "Office language. No buyer talks like this.", "items": [
    "leverage", "streamline", "streamlined", "optimize your workflow", "robust", "synergy", "holistic approach", "supercharge", "turbocharge", "skyrocket", "harness the power", "harness the power of", "tap into", "delve", "dive into", "dive in", "deep dive", "embark on", "navigate the complexities", "paradigm shift", "actionable insights", "data-driven decisions", "pain points", "value proposition", "take control of", "boost your productivity"
  ]},
  {"scope": "generic", "kind": "phrase", "reason": "Brochure mood. Describe what a person would see, touch or hear.", "items": [
    "curated selection", "carefully curated", "thoughtfully curated", "thoughtfully designed", "meticulously crafted", "expertly crafted", "lovingly crafted", "crafted with care", "crafted with love", "made with love", "passionate about", "attention to detail", "perfect blend", "perfect balance", "perfect combination", "perfect for any occasion", "timeless elegance", "timeless design", "effortless style", "elevate your style", "make a statement", "nestled", "bustling", "a tapestry of", "a symphony of", "indulge in", "treat yourself", "because you deserve", "you deserve", "you deserve it", "embrace the", "ignite your", "fuel your passion", "live your best life", "best version of yourself", "dream big"
  ]},
  {"scope": "generic", "kind": "phrase", "reason": "A tired push. Say what they get by tapping.", "items": [
    "look no further", "what are you waiting for", "don't miss out", "don't miss this", "don't wait", "experience the difference", "feel the difference", "see the difference", "taste the difference", "discover the difference", "experience the magic", "join the revolution", "join the movement", "join thousands of", "trusted by thousands", "loved by thousands", "loved by millions", "learn more today", "shop now and save", "the secret to", "you won't believe", "this changes everything", "take the first step", "start your journey", "your journey starts here", "one weird trick"
  ]},
  {"scope": "generic", "kind": "pattern", "reason": "Filler verb. Name the real result. Literal uses, such as unlocking a door, are fine.", "items": [
    "\\bunlock(?:s|ed|ing)?\\b(?!\\s+(?:(?:the|your|a|any|every)\\s+)?(?:\\w+\\s+)?(?:door|doors|gate|phone|car|bike|scooter|box|case|screen|lock|garage|locker|drawer))",
    "\\belevat(?:e|es|ed|ing)\\s+(?:your|the|every|any|everyday|how|our)\\b",
    "\\brevolutioni[sz](?:e|es|ed|ing)\\b",
    "\\b(?:transform|reimagine|redefine|revamp|reinvent)(?:s|d|ed|ing)?\\s+(?:your|the way|how)\\b",
    "\\bempower(?:s|ed|ing|ment)?\\b",
    "\\bmaximi[sz](?:e|es|ing)\\s+your\\b",
    "\\bseamless(?:ly)\\b|\\bseamless\\s+(?:experience|integration|process|workflow|journey|way|transition|checkout|booking|service|solution|connection|communication|collaboration|payments?)\\b"
  ]},
  {"scope": "generic", "kind": "pattern", "reason": "The \"not this, but that\" trick. Say only the second half.", "items": [
    "\\b(?:it|this|that|we|they)(?:['’](?:s|re)|\\s+(?:is|are))(?:n['’]t|\\s+not)\\s+(?:just|only|simply|merely)\\b",
    "\\b(?:is|are)n['’]t\\s+(?:just|only|simply)\\s+(?:an?|the|about)\\b",
    "\\bnot\\s+(?:just|only|simply)\\s+(?:an?|the|another|about)\\b",
    "\\bnot\\s+(?:just|only)\\b[^.!?]{1,60}\\bbut(?:\\s+also)?\\b",
    "\\bmore\\s+than\\s+(?:just\\s+)?an?\\s+\\w+(?:\\s+\\w+)?[.:;,!]\\s*it(?:['’]s|\\s+is)\\b",
    "\\bmore\\s+than\\s+just\\b",
    "\\bit(?:['’]s\\s+not|\\s+isn['’]t|\\s+is\\s+not)\\s+about\\b[^.!?]{1,60}[.,;!]\\s*it(?:['’]s|\\s+is)\\s+about\\b"
  ]},
  {"scope": "generic", "kind": "pattern", "reason": "A sentence shape that thousands of generated ads share.", "items": [
    "\\bsay\\s+(?:goodbye|good-bye|farewell|hello|bye)\\s+to\\b",
    "\\bno\\s+[^.!?,]{1,30}[.,]\\s*no\\s+[^.!?,]{1,30}[.,]\\s*(?:just|only)\\b",
    "\\b(?:less|fewer)\\s+\\p{L}+(?:\\s+\\p{L}+)?[.,]\\s*more\\s+\\p{L}+",
    "(?:^|[.!?]\\s+)\\p{L}+\\.\\s+\\p{L}+\\.\\s+\\p{L}+\\.(?:\\s|$)",
    "\\bwhere\\s+\\p{L}+(?:\\s+\\p{L}+)?\\s+meets\\s+\\p{L}+",
    "\\bwhether\\s+you(?:['’]re|\\s+are)\\b[^.!?]{1,80}\\bor\\b",
    "\\bfrom\\s+[^.!?]{1,40}\\s+to\\s+[^.!?]{1,40},\\s+we(?:['’]ve|\\s+have)\\b",
    "\\bthat(?:['’]s|\\s+is)\\s+where\\b[^.!?]{1,40}\\bcomes?\\s+in\\b",
    "(?:^|[.!?]\\s+|\\b(?:the|your)\\s+)[^.!?]{1,30},\\s*(?:reimagined|redefined|elevated|reinvented|simplified|perfected)\\b",
    "\\bthe\\s+future\\s+of\\b[^.!?]{1,40}\\bis\\s+here\\b",
    "\\bthe\\s+(?:result|best\\s+part|worst\\s+part|secret|solution|answer|kicker)\\?"
  ]},
  {"scope": "generic", "kind": "pattern", "reason": "The first line every generated ad starts with. Open on a detail instead.", "items": [
    "^\\s*(?:tired|sick|fed\\s+up)\\s+of\\b[^.!?]*\\?",
    "^\\s*(?:struggling|wrestling)\\s+(?:with|to)\\b[^.!?]*\\?",
    "^\\s*(?:ready|looking|want|dreaming)\\s+(?:to|for|of)\\b[^.!?]*\\?",
    "^\\s*(?:introducing|discover|experience|meet\\s+(?:the|your))\\b",
    "^\\s*(?:hey|attention|calling\\s+all)\\b"
  ]},
  {"scope": "generic", "kind": "pattern", "reason": "Punctuation and decoration that mark machine-written text.", "items": [
    "—", "\\s–\\s", "[🚀✨💫🌟💯]", "!{2,}", "(?:#[\\p{L}\\p{N}_]+[\\s,]*){4,}"
  ]},
  {"scope": "visual", "kind": "phrase", "reason": "Reads as a computer-made picture at first glance.", "items": [
    "glowing orbs", "floating 3D shapes", "purple to blue gradient", "neon grid", "holographic interface", "glowing particles and light trails", "lens flare", "plastic skin with no pores", "perfectly symmetrical model face", "isometric 3D people", "robot hand touching a human hand", "phone floating in empty space", "product floating in a liquid splash", "teal and orange colour grade", "extreme background blur on everything", "unreadable made-up text", "warped or extra fingers"
  ]},
  {"scope": "visual", "kind": "phrase", "reason": "A stock photo everyone has scrolled past.", "items": [
    "generic handshake", "office team laughing at a laptop", "smiling worker with a headset", "person jumping with arms raised", "hands holding a small plant", "lightbulb standing for an idea", "puzzle pieces fitting together", "chess pieces standing for strategy", "person on a mountain summit", "rocket taking off", "city skyline with network lines", "arrow chart going up", "falling gold coins", "confetti burst", "woman laughing at a salad", "businessman pointing at empty air"
  ]},
  {"scope": "visual", "kind": "phrase", "reason": "A staging habit that makes every brand look the same. Put the product where it is used.", "items": [
    "product on a marble podium", "product on a plain white background with a soft shadow", "flat lay with eucalyptus leaves", "pastel pedestal with an arch", "scattered ingredients floating around the product", "person holding the product up beside their face and smiling at the camera"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Promises an outcome nobody can promise. Platforms reject it.", "items": [
    "\\b(?:results?|success|approval|profits?|income|earnings|weight\\s+loss|returns?)\\s+(?:is\\s+|are\\s+)?guaranteed\\b",
    "\\bguarantee[ds]?\\s+(?:you\\s+)?(?:\\p{L}+\\s+){0,2}(?:results?|success|approval|profits?|income|weight\\s+loss|returns\\s+on)\\b",
    "\\b100\\s?%\\s+(?:effective|safe|cure|success|guaranteed|risk[- ]free)",
    "\\b(?:instant|overnight|immediate)\\s+(?:results?|success|relief|weight\\s+loss|approval)\\b",
    "\\bmiracle\\b",
    "\\b(?:works?|working)\\s+for\\s+everyone\\b"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Health claim. Needs published evidence, and many platforms refuse it even then.", "items": [
    "\\b(?:cures?|heals?|treats?|reverses?|eliminates?|gets?\\s+rid\\s+of)\\s+(?:your\\s+|all\\s+)?(?:\\p{L}+\\s+)?(?:anxiety|depression|insomnia|diabetes|cancer|arthritis|eczema|psoriasis|acne|migraines?|adhd|pain|infections?|disease)\\b",
    "\\b(?:lose|drop|shed|burn)\\s+(?:up\\s+to\\s+)?\\d+\\s*(?:kg|kilos?|lbs?|pounds?|stone|inches|cm|%)",
    "\\b(?:clinically|scientifically|medically)\\s+(?:proven|tested|approved)\\b",
    "\\b(?:doctor|dermatologist|dentist|vet|fda|ce)[- ](?:approved|recommended|certified)\\b",
    "\\b(?:detox(?:es|ify|ifies)?|flush(?:es)?\\s+(?:out\\s+)?toxins)\\b"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Before and after claims about bodies, skin, teeth or hair are rejected on most platforms.", "items": [
    "\\b(?:body|weight|belly|tummy|skin|face|wrinkles?|acne|scars?|hair|teeth|smile|waist)\\b[^.!?]{0,40}\\bbefore\\s*(?:and|&|\\/)\\s*after\\b",
    "\\bbefore\\s*(?:and|&|\\/)\\s*after\\b[^.!?]{0,40}\\b(?:body|weight|belly|tummy|skin|face|wrinkles?|acne|scars?|hair|teeth|smile|waist)\\b",
    "\\b(?:look|feel)\\s+(?:\\d+\\s+years\\s+)?(?:younger|thinner|slimmer)\\b"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Points at something private about the reader. Describe the product or the situation instead.", "items": [
    "\\bare\\s+you\\s+(?:overweight|obese|fat|depressed|anxious|lonely|single|divorced|broke|bankrupt|in\\s+debt|unemployed|jobless|disabled|diabetic|pregnant|infertile|gay|lesbian|bisexual|trans|muslim|christian|jewish|hindu|an?\\s+(?:addict|alcoholic|immigrant|veteran|single\\s+(?:mum|mom|dad|parent)))\\b",
    "\\b(?:your|you\\s+have|you\\s+suffer\\s+from|suffering\\s+from|living\\s+with\\s+your)\\s+(?:depression|anxiety|debt|bad\\s+credit|obesity|weight\\s+problem|addiction|disability|diabetes|divorce|criminal\\s+record)\\b",
    "\\b(?:because|since|now\\s+that)\\s+you(?:['’]re|\\s+are)\\s+(?:over\\s+)?\\d{2}\\b",
    "\\b(?:meet|find|join)\\s+(?:other\\s+)?(?:\\p{L}+\\s+)?(?:singles|christians|muslims|jews|gays|seniors)\\b",
    "\\bwe\\s+(?:know|saw|noticed)\\s+(?:that\\s+)?you(?:['’]ve|['’]re|\\s)"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Urgency is allowed only when the facts show a real date, stock level or number of places.", "items": [
    "\\b(?:last\\s+chance|final\\s+hours?|hurry|act\\s+(?:now|fast)|selling\\s+(?:out\\s+)?fast|going\\s+fast|while\\s+(?:stocks?|supplies)\\s+lasts?)\\b",
    "\\bends\\s+(?:tonight|today|tomorrow|soon|at\\s+midnight)\\b",
    "\\bonly\\s+(?:\\d+|a\\s+few)\\s+(?:\\p{L}+\\s+)?(?:left|remaining|spots?|seats?|places?)\\b",
    "\\bbefore\\s+it(?:['’]s|\\s+is)\\s+(?:too\\s+late|gone)\\b",
    "\\b(?:limited[- ]time\\s+(?:offer|only|deal)|for\\s+a\\s+limited\\s+time)\\b"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Money claim. Platforms treat it as a scam signal unless it is proven and licensed.", "items": [
    "\\b(?:earn|make)\\s+(?:up\\s+to\\s+|over\\s+)?[$€£₺]?\\s?\\d[\\d.,]*\\s?(?:k|€|£|₺)?\\s*(?:\\p{L}+\\s+)?(?:a|per|every|each|\\/)\\s*(?:day|week|month|hour)\\b",
    "\\b(?:passive\\s+income|get\\s+rich|financial\\s+freedom|double\\s+your\\s+money|free\\s+money|easy\\s+money|no\\s+credit\\s+check)\\b",
    "\\brisk[- ]free\\s+(?:investment|returns?|profits?|trading)\\b"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "A ranking claim. Keep it only when the facts name who ranked it and when.", "items": [
    "(?:^|\\s)#\\s?1\\b", "\\b(?:number\\s+one|no\\.\\s?1)\\b", "\\b(?:world|country|nation|city|market|industry)['’]s\\s+(?:best|leading|favou?rite|most\\s+trusted)\\b", "\\b(?:lowest|cheapest|best)\\s+prices?\\s+(?:guaranteed|anywhere|online|in\\s+town)\\b"
  ]},
  {"scope": "policy", "kind": "pattern", "reason": "Looks like a trick or a fake notice. Platforms reject it.", "items": [
    "\\b(?:you(?:['’]ve|\\s+have)\\s+(?:won|been\\s+selected)|congratulations,?\\s+you|claim\\s+your\\s+(?:prize|reward))\\b",
    "\\b(?:click\\s+here|tap\\s+here\\s+now)\\b",
    "\\b(?:approved|endorsed|recommended)\\s+by\\s+(?:facebook|instagram|meta|tiktok|snapchat|reddit|twitter)\\b",
    "\\b(?:doctors|banks|experts|they)\\s+(?:hate|don['’]t\\s+want\\s+you\\s+to\\s+know)\\b"
  ]}
]$banned$::jsonb) as g(scope text, kind text, reason text, items jsonb), jsonb_array_elements_text(g.items) as item
on conflict (workspace_id, phrase) do update set kind = excluded.kind, scope = excluded.scope, reason = excluded.reason;

-- Vertical safe areas (platforms.safe_area), as shares of a 1080 x 1920 frame. Checked 2026-12-12.
-- tiktok: 240 px top, 660 px bottom, 120 px sides, a 180 x 1080 px button column, as measured on TikTok's own In-Feed Standard template by manypixels.co and adnabu.com.
-- snapchat: 150 px top, 330 px bottom and about 6% each side, as published for single image and video ads. meta: 14% top, 35% bottom, 6% each side, for stories and reels.
-- TikTok and Snapchat publish templates and a switch in their ad managers, not numbers, so compare with those when an ad looks tight.
update public.platforms p set safe_area = v.area from (values
  ('tiktok', '{"top": 0.125, "bottom": 0.344, "left": 0.111, "right": 0.111, "buttons": {"width": 0.167, "height": 0.563}}'::jsonb),
  ('snapchat', '{"top": 0.078, "bottom": 0.172, "left": 0.06, "right": 0.06, "buttons": {"width": 0.06, "height": 0}}'::jsonb),
  ('meta', '{"top": 0.14, "bottom": 0.35, "left": 0.06, "right": 0.06, "buttons": {"width": 0.12, "height": 0.5}}'::jsonb)
) as v (key, area) where p.key = v.key;
