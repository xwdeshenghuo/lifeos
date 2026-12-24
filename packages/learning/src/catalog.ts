import type { CoursePack, Lesson, Task } from './content.js';

export type TaskStage = 'ear' | 'produce' | 'transfer' | 'exit';

export interface KnowledgeItem {
  id: string;
  lessonId: number;
  kind: 'vocab' | 'pattern';
  idn: string;
  zh: string;
  note?: string;
}

export interface TaskOccurrence {
  lessonId: number;
  stage: TaskStage;
  task: Task;
}

export interface LessonSummary {
  id: number;
  slug: string;
  title: string;
  titleZh: string;
  place: string;
  placeZh: string;
  minutes: number;
}

/**
 * Read-only index over course content. The UI and engines share this catalog;
 * neither needs to know how lessons happened to be stored on disk.
 */
export class CourseCatalog {
  private readonly lessons = new Map<number, Lesson>();
  private readonly items = new Map<string, KnowledgeItem>();
  private readonly tasks = new Map<string, TaskOccurrence>();
  private readonly tasksByItem = new Map<string, TaskOccurrence[]>();

  constructor(readonly pack: CoursePack) {
    const lessonIds = new Set<number>();
    const slugs = new Set<string>();

    for (const lesson of pack.lessons) {
      if (lessonIds.has(lesson.id)) throw new Error(`Duplicate lesson id: ${lesson.id}`);
      if (slugs.has(lesson.slug)) throw new Error(`Duplicate lesson slug: ${lesson.slug}`);
      lessonIds.add(lesson.id);
      slugs.add(lesson.slug);
      this.lessons.set(lesson.id, lesson);

      const localItemIds = new Set<string>();
      for (const vocab of lesson.vocab) {
        this.registerItem(localItemIds, {
          id: vocab.id,
          lessonId: lesson.id,
          kind: 'vocab',
          idn: vocab.idn,
          zh: vocab.zh,
          note: vocab.note
        });
      }
      for (const pattern of lesson.patterns) {
        this.registerItem(localItemIds, {
          id: pattern.id,
          lessonId: lesson.id,
          kind: 'pattern',
          idn: pattern.pattern,
          zh: pattern.zh,
          note: pattern.explain
        });
      }

      const stages: Array<[TaskStage, Task[]]> = [
        ['ear', lesson.ear],
        ['produce', lesson.produce],
        ['transfer', lesson.transfer],
        ['exit', lesson.exit]
      ];
      for (const [stage, tasks] of stages) {
        for (const task of tasks) {
          if (this.tasks.has(task.id)) throw new Error(`Duplicate task id: ${task.id}`);
          for (const itemId of task.itemIds) {
            if (!this.items.has(itemId)) {
              throw new Error(`Task ${task.id} references unknown item ${itemId}`);
            }
            const occurrences = this.tasksByItem.get(itemId) ?? [];
            occurrences.push({ lessonId: lesson.id, stage, task });
            this.tasksByItem.set(itemId, occurrences);
          }
          this.tasks.set(task.id, { lessonId: lesson.id, stage, task });
        }
      }
    }
  }

  private registerItem(local: Set<string>, item: KnowledgeItem): void {
    if (local.has(item.id)) throw new Error(`Duplicate item id in lesson ${item.lessonId}: ${item.id}`);
    if (this.items.has(item.id)) throw new Error(`Item id is reused across lessons: ${item.id}`);
    local.add(item.id);
    this.items.set(item.id, item);
  }

  getLesson(id: number): Lesson {
    const lesson = this.lessons.get(id);
    if (!lesson) throw new Error(`Lesson not found: ${id}`);
    return lesson;
  }

  listLessons(): LessonSummary[] {
    return [...this.lessons.values()]
      .sort((a, b) => a.id - b.id)
      .map((lesson) => ({
        id: lesson.id,
        slug: lesson.slug,
        title: lesson.title,
        titleZh: lesson.titleZh,
        place: lesson.place,
        placeZh: lesson.placeZh,
        minutes: lesson.minutes
      }));
  }

  listItems(): KnowledgeItem[] {
    return [...this.items.values()];
  }

  getItem(id: string): KnowledgeItem | undefined {
    return this.items.get(id);
  }

  getTask(id: string): TaskOccurrence | undefined {
    return this.tasks.get(id);
  }

  tasksForItem(itemId: string): TaskOccurrence[] {
    return [...(this.tasksByItem.get(itemId) ?? [])];
  }

  visibleTaskIds(): string[] {
    return [...this.tasks.keys()];
  }

  lessonTaskIds(lessonId: number): string[] {
    const lesson = this.getLesson(lessonId);
    return [...lesson.ear, ...lesson.produce, ...lesson.transfer, ...lesson.exit].map((task) => task.id);
  }
}
