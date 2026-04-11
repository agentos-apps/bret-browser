declare module 'better-sqlite3' {
  export interface RunResult {
    changes: number
    lastInsertRowid: number | bigint
  }

  export interface Statement<BindParameters extends unknown[] | Record<string, unknown> = unknown[]> {
    all(...params: BindParameters extends unknown[] ? BindParameters : [BindParameters]): unknown[]
    get(...params: BindParameters extends unknown[] ? BindParameters : [BindParameters]): unknown
    run(...params: BindParameters extends unknown[] ? BindParameters : [BindParameters]): RunResult
  }

  export default class Database {
    constructor(filename: string, options?: Record<string, unknown>)
    pragma(source: string): unknown
    exec(source: string): this
    prepare<BindParameters extends unknown[] | Record<string, unknown> = unknown[]>(source: string): Statement<BindParameters>
    close(): void
  }
}
