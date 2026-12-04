import { Injectable } from "@angular/core"
import { DateTime } from "luxon"
import { Todo, GetAllTodos } from "../models/Todo"
import { Appointment, GetAllAppointments } from "../models/Appointment"
import { TodoList, GetAllTodoLists } from "../models/TodoList"
import { Dav, PromiseHolder } from "dav-js"
import * as DavUIComponents from "dav-ui-components"
import { SettingsService } from "./settings-service"
import {
	sortAppointments,
	getRootOfTodo,
	convertStringToTheme
} from "src/app/utils"
import { Theme } from "src/app/types"
import { themeKey, lightThemeKey, darkThemeKey } from "src/app/constants"

@Injectable()
export class DataService {
	dav = Dav
	locale: string = navigator.language
	userPromiseHolder = new PromiseHolder()
	appointmentsPromiseHolder = new PromiseHolder()
	todosPromiseHolder = new PromiseHolder()
	todoListsPromiseHolder = new PromiseHolder()
	updateInstalled: boolean = false

	allAppointments: Appointment[] = []
	allTodos: Todo[] = []
	allTodoLists: TodoList[] = []
	appointmentsChanged: boolean = true
	todosChanged: boolean = true
	todoListsChanged: boolean = true

	//#region All pages
	isMobile: boolean = false
	darkTheme: boolean = false
	contentContainer: HTMLDivElement = null
	isLoadingAllAppointments: boolean = false
	isLoadingAllTodos: boolean = false
	isLoadingAllTodoLists: boolean = false
	updatedTodoLists: string[] = []
	//#endregion

	constructor(private settingsService: SettingsService) {
		this.loadAllAppointments()
		this.loadAllTodos()
		this.loadAllTodoLists()
	}

	async loadTheme(theme?: Theme) {
		if (theme == null) {
			// Get the theme from the settings
			theme = convertStringToTheme(await this.settingsService.getTheme())
		}

		switch (theme) {
			case Theme.Dark:
				this.darkTheme = true
				break
			case Theme.System:
				// Get the browser theme
				let darkTheme = false

				if (window.matchMedia) {
					let colorScheme = window.matchMedia(
						"(prefers-color-scheme: dark)"
					)

					darkTheme = colorScheme.matches
					colorScheme.onchange = () => this.loadTheme()
				}

				this.darkTheme = darkTheme
				break
			default:
				this.darkTheme = false
				break
		}

		document.body.setAttribute(
			themeKey,
			this.darkTheme ? darkThemeKey : lightThemeKey
		)

		DavUIComponents.setTheme(
			this.darkTheme
				? DavUIComponents.Theme.dark
				: DavUIComponents.Theme.light
		)
	}

	async loadAppointments() {
		await this.appointmentsPromiseHolder.AwaitResult()

		if (this.appointmentsChanged) {
			await this.loadAllAppointments()
		}
	}

	async loadTodos() {
		await this.todosPromiseHolder.AwaitResult()

		if (this.todosChanged) {
			await this.loadAllTodos()
		}
	}

	async loadTodoLists() {
		await this.todoListsPromiseHolder.AwaitResult()

		if (this.todoListsChanged) {
			await this.loadAllTodoLists()
		}
	}

	private async loadAllAppointments() {
		if (this.isLoadingAllAppointments) return
		this.isLoadingAllAppointments = true

		this.allAppointments = []

		var appointments = await GetAllAppointments()

		for (let appointment of appointments) {
			this.allAppointments.push(appointment)
		}

		this.isLoadingAllAppointments = false
		this.appointmentsChanged = false
		this.appointmentsPromiseHolder.Resolve()
	}

	private async loadAllTodos() {
		if (this.isLoadingAllTodos) return
		this.isLoadingAllTodos = true

		this.allTodos = []

		// Load todos
		var todos = await GetAllTodos()

		for (let todo of todos) {
			this.allTodos.push(todo)
		}

		this.isLoadingAllTodos = false
		this.todosChanged = false
		this.todosPromiseHolder.Resolve()
	}

	private async loadAllTodoLists() {
		if (this.isLoadingAllTodoLists) return
		this.isLoadingAllTodoLists = true

		this.allTodoLists = []

		// Load todo lists
		let todoLists = await GetAllTodoLists()

		for (let todoList of todoLists) {
			this.allTodoLists.push(todoList)
		}

		this.isLoadingAllTodoLists = false
		this.todoListsChanged = false
		this.todoListsPromiseHolder.Resolve()
	}

	getAppointmentsOfDay(day: DateTime) {
		let appointments: Appointment[] = []

		for (let appointment of this.allAppointments) {
			if (DateTime.fromSeconds(appointment.start).hasSame(day, "day")) {
				appointments.push(appointment)
			}
		}

		sortAppointments(appointments)

		return appointments
	}

	/**
	 * Returns a numeric key identifying the calendar day of the given date,
	 * e.g. 20261204 for 2026-12-04
	 */
	getDayKey(date: DateTime): number {
		return date.year * 10000 + date.month * 100 + date.day
	}

	/**
	 * Groups all appointments by day in a single pass.
	 * Use this instead of calling getAppointmentsOfDay for many days.
	 */
	getAppointmentsByDay(): Map<number, Appointment[]> {
		let result = new Map<number, Appointment[]>()

		for (let appointment of this.allAppointments) {
			if (appointment.start == null) continue

			let key = this.getDayKey(DateTime.fromSeconds(appointment.start))
			let appointments = result.get(key)

			if (appointments == null) {
				result.set(key, [appointment])
			} else {
				appointments.push(appointment)
			}
		}

		for (let appointments of result.values()) {
			sortAppointments(appointments)
		}

		return result
	}

	/**
	 * Groups all todos by day in a single pass.
	 * Use this instead of calling getTodosOfDay for many days.
	 */
	getTodosByDay(
		includeCompleted: boolean = false,
		includeSubItems: boolean = false
	): Map<number, Todo[]> {
		let result = new Map<number, Todo[]>()
		let todoListsByUuid = new Map<string, TodoList>()

		for (let todoList of this.allTodoLists) {
			todoListsByUuid.set(todoList.uuid, todoList)
		}

		for (let todo of this.allTodos) {
			if (!includeCompleted && todo.completed) continue

			let parent: Todo | TodoList = todo

			if (includeSubItems && todo.list != null) {
				// Get the top parent list of the todo
				let root = this.findRootTodoList(todo.list, todoListsByUuid)
				if (root != null) parent = root
			}

			if (parent.time == null) continue

			let key = this.getDayKey(DateTime.fromSeconds(parent.time))
			let todos = result.get(key)

			if (todos == null) {
				result.set(key, [todo])
			} else {
				todos.push(todo)
			}
		}

		return result
	}

	private findRootTodoList(
		listUuid: string,
		todoListsByUuid: Map<string, TodoList>
	): TodoList {
		let current = todoListsByUuid.get(listUuid)
		let visited = new Set<string>()

		while (current != null && current.list != null) {
			// Protect against cyclic references
			if (visited.has(current.uuid)) return null
			visited.add(current.uuid)

			current = todoListsByUuid.get(current.list)
		}

		return current ?? null
	}

	getTodosOfDay(
		day: DateTime,
		includeCompleted: boolean = false,
		includeSubItems: boolean = false
	) {
		let todos: Todo[] = []

		for (let todo of this.allTodos) {
			let parent: Todo | TodoList = todo

			if (includeSubItems && todo.list != null) {
				// Get the top parent list of the todo
				let root = getRootOfTodo(todo, this.allTodoLists)
				if (root != null) parent = root
			}

			if (
				DateTime.fromSeconds(parent.time).hasSame(day, "day") &&
				(includeCompleted || !todo.completed)
			) {
				todos.push(todo)
			}
		}

		return todos
	}

	getTodoListsOfDay(day: DateTime) {
		let todoLists: TodoList[] = []

		for (let todoList of this.allTodoLists) {
			if (DateTime.fromSeconds(todoList.time).hasSame(day, "day")) {
				todoLists.push(todoList)
			}
		}

		return todoLists
	}
}
