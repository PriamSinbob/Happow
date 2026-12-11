# Happow — purpose and the owner's decisions

Dec 10, 2026

The owner's answers from a long question-by-question session on the whole project (9–10 Dec 2026). Where this file differs from [REDESIGN.md](REDESIGN.md) or older docs, this file wins. The work that follows from it is in [PLAN.md](PLAN.md).

## Purpose

Someone opens Happow to know whether something is happening nearby, now or soon, and closes it once they have found something interesting they did not know about.

- **Discovery is the win, going is a bonus.** Learning about an event and not going still counts: it gives people something to talk about, widens what they know of their area and is a reason to open the app on a night they cannot go out. So everything must be easy to see and moving around the app easy.
- **Events are people and their ideas, not business.** Big and paid events are ideas too, only more advanced: size and money are not the line.
- **Finding and adding belong together.** The owner uses both and each feeds the other. The purpose is to change how people meet and talk about hyperlocal events, since nothing does that well today; filling the map from other sources helps.
- **Why the alternatives fail:** Facebook Events is text you read and piece together in your head (date, place, details, then into your own calendar), and fewer people use Facebook. Meetup charges from day one, even for non-profit events, is crowded and cannot be narrowed to 1 km. Happow shows time and place at a glance, is free to post on and is built around walking distance.

## Where

- **Local everywhere.** The whole country is covered with the same local, close-up app; small towns are not left out.
- **An empty map is an invitation.** People in a place that looks dead are the ones to fill it, and that changes how they see their town.
- **Start in Wrocław, with students,** for momentum. They live close together, around campuses and dorms.

## What people see

- **No guessing of taste.** People choose by company (kids, a partner, friends) as much as by taste, and suggestions lock people into one corner. Order is by time and distance; personal tools are what the person sets themselves.
- **A rich quick view.** Wordless labels on rows and cards (glyphs, per DESIGN.md) so people can choose without opening details.
- **Repeat visits look wider, not "new since last".** Events do not appear every few hours. A second visit widens the view: a larger area, further ahead.
- **A questionnaire in settings** on what someone would like to see more of: an option, to decide later.

## Two faces

One app with a switch between a finding face and a hosting face (adding and managing), the two linked.

## What an event is

- **An event is something you would miss by coming at another time:** a concert, a quiz night, a market, a garage sale.
- **A deal is not an event.** A happy hour or a discount changes the price of something that is there anyway. It is a label on the place's card, never a pin.
- **Deals are visible ahead of time.** A one-hour deal 1 km away is useless if found too late; known earlier, it lets people plan their visit. Places show what is open and which deal runs at the time chosen on the time line, not only now.

## People and groups

- **Groups are plain lists in the account,** made by hand from users and email addresses: any size, tagged. No checks by email domain: invitations must reach anyone, private addresses included. It is not a corporate tool.
- **Collecting addresses:** an event or group can have a shared address that adds everyone who replies to the list, with each person's consent (they agree to be added when they reply).
- **Private group events matter for students:** a party shared with a whole class or dorm, so they can see what is on, choose where and when to go, chain several and keep track.
- **A profile is a name only.** No photo and no personal details, so attention stays on the event, not on looks. The one exception is the help photo below, which is not part of the profile.
- **Where inside a building** must be quick to read, for parties too, where people move between floors and cannot find the flat: a simple drawing of the building with the floor marked, left or right of the stairs or lift, and the flat number. Dozens of events in one house must not pile up unreadably on one pin.

## Responsibility and safety

- **The organiser is responsible for their event,** never Happow. A forwarded invitation is the forwarder's doing. (Happow still acts on reports about content, as EU law requires: the report button and moderation already do that.)
- **A help button** alerts a list of app users the person chose in advance: a push notification and a blinking dot on their maps, shown to no one else. Pranks stay among close friends and limit themselves. Nothing is sent to an event's other guests: in a big venue that would cause panic. To settle when built: how the emergency number 112 comes first, how the alert ends, how long the location is shared.
- **A help photo** (Dec 11, 2026): one selfie on the day, so the help list can recognise the person by today's look and outfit. General looks only: shrunk small on the phone (better photos are on friends' and family's phones anyway), taken with the camera, not picked from the gallery, on the phone. The help list sees it only while that person's alert is on and for a while after it ends (`help.photo.afterEndHours`); nobody else ever does. It is deleted a day after it was taken (`help.photo.keepHours`), never while it may still be shown. The phone app reminds before an event the person is going to, and on arrival.

## Features: how they arrive

- **A short welcome tutorial,** with feature switches in settings. More features arrive later as a popup to accept and try, saying everything is in settings. They are features, not experiments: there is no "Lab".
- **Check-in is a tap** ("I'm here" on arrival). Doing it automatically with location permission may come later.
- **No goals before a feature opens.** Chains, Last seats and Yesterday are there from day one.
- **No stamps.** Collecting things on the phone at an event works against being there in person. A chain stop counts as visited when the person taps "I'm here".
- **Last seats shows only when there are some;** otherwise it is not shown at all.
- **Yesterday** is useful to check what just happened, and could be used to reopen a similar event.
- **Mystery walk is a gimmick,** parked until the end.

## Money

- **A project that costs the owner nothing to run,** ready for momentum: features that cost money to run and are nice to have, never needed to use the app, can be paid.
- **Early users get premium free, maybe for good,** and are told openly which features are premium. Later users choose between a free plan that lets them do everything and paid extras.
- **Adding an event costs nothing:** typing it in uses no AI. AI reading of photos and posters is a convenience with limits against abuse, and a plain form is always there.
