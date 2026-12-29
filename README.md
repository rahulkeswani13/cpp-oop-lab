# C++ OOP Lab

A local-first course for learning practical C++20 and object-oriented design. The curriculum covers 20 topics, from reading C++ and understanding object lifetimes to polymorphism, templates, and threads.

Browse the course online at [cpp-oop-lab.vercel.app](https://cpp-oop-lab.vercel.app/).

- **Follow the course path.** Work through the 20 topics in order or open any topic. Each numbered ring shows overall progress, including practice.
- **Track each level.** The four steps show how much you’ve completed at each level as you learn to understand, trace, diagnose, and defend C++ code.
- **Practice on every topic.** Download the practice files as a `.tar` archive or open the in-page editor for supported exercises.
- **Compile and run locally.** The Practice Lab uses the C++20 compiler on your machine and shows its output in the page. Lesson checkmarks and lab drafts stay in your browser.

## Run locally

Use Node.js 22.12 or later. The Practice Lab also needs a C++20 compiler on your machine.

```sh
npm ci
npm run dev -- --port 5222
```

Open `http://localhost:5222`. Choose a topic, work through its four lesson pages, then open **Practice**. The in-page compiler runs through the local development server.

## Screenshots

![Course path with the primer at 65% and its first three level steps filled](docs/screenshots/01-curriculum-index.png)

*In this example, finishing L1 through L3 completes 26 of the primer’s 40 units (65%). L4 and the practice exercises remain.*

![Primer L1: level navigation, unit picker, and the first lesson](docs/screenshots/02-topic-levels.png)

*The primer shows level navigation and the unit picker.*

![Threads lesson: mutex holders, with a code sample and sources](docs/screenshots/03-threads-lesson.png)

*The threads lesson pairs a mutex example with source references.*

![Polymorphism quiz: predict the output, then the explanation](docs/screenshots/04-quiz-feedback.png)

*The polymorphism quiz asks you to predict output and explains the result.*

![Practice lab: edit, compile, and run a primer exercise in the page](docs/screenshots/05-practice-lab.png)

*The local practice lab displays the editor, compiler output, and program output.*

## Learn more

- [Curriculum plan](docs/full-curriculum-plan.md) for topic order and learning goals.
- [Contributor guide](AGENTS.md) for development commands and lesson authoring.
