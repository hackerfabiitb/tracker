<script>
	import TaskForm from '$lib/TaskForm.svelte';
</script>

<main>
	<h2 class="page-title">Quick add</h2>
	<TaskForm />
</main>

<style>
	main {
		padding: 14px 12px;
		max-width: 560px;
		margin: 0 auto;
	}
	.page-title {
		font-size: 17px;
		font-weight: 600;
		margin-bottom: 10px;
	}
	/* Phones: the nav's + Add already says where you are. */
	@media (max-width: 600px) {
		main {
			padding: 10px 10px 0;
		}
		.page-title {
			display: none;
		}
	}
</style>
